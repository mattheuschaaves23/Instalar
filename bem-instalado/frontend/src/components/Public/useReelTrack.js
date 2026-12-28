import { useEffect, useRef, useState } from 'react';

const dragThreshold = 6;
const sampleWindow = 100; // ms: only the final flick should affect the release.
const motion = {
  snap: 220, advance: 850,
  minSpeed: 2, maxSpeed: 18, // covers per second
  baseGlide: 600, glidePerSpeed: 75, // milliseconds
};

function release(drag, here, time) {
  const first = drag.samples[0];
  const last = drag.samples.at(-1);
  const held = time - last.time;
  if (held >= sampleWindow) return null;
  // A long press before the first move doesn't count as time spent swiping.
  const elapsed = Math.max(16, Math.min(sampleWindow, last.time - first.time) + held);
  const velocity = (first.x - last.x) / drag.pitch * 1000 / elapsed;
  const speed = Math.min(motion.maxSpeed, Math.abs(velocity));
  if (speed < motion.minSpeed) return null;

  // Limit peak speed, not distance: a harder flick should coast for longer.
  // Cubic ease-out starts at 3 × distance / duration. Match that speed
  // again after rounding to a whole cover so the glide ends without a snap.
  const duration = motion.baseGlide + speed * motion.glidePerSpeed;
  const distance = speed * duration / 3000;
  const target = Math.round(here + Math.sign(velocity) * distance);
  return { target, duration: 3000 * Math.abs(target - here) / speed };
}

export function useReelTrack(count, { reduced, allowGlide, paused, setPaused }) {
  const track = useRef(null);
  const gesture = useRef(null);
  const blockClick = useRef(false);
  const position = useRef(0);
  const frame = useRef(null);
  const [center, setCenter] = useState(0);
  const [visible, setVisible] = useState(false);
  const [hovered, setHovered] = useState(false);

  function stop() {
    if (frame.current !== null) cancelAnimationFrame(frame.current.id);
    frame.current = null;
  }

  // Fractional positions keep the perspective continuous, including across the seam.
  function paint(value) {
    position.current = value;
    for (let index = 0; index < count; index++) {
      const offset = index - value;
      const slot = offset - count * Math.round(offset / count);
      track.current.children[index].style.setProperty('--slot', slot);
    }
  }

  function settle(target, duration, gliding = false) {
    stop();
    const start = position.current;
    const end = ((target % count) + count) % count;
    setCenter(end);
    function finish() {
      paint(end);
      frame.current = null;
    }
    // A manual flick can be enabled separately from autoplay and keyboard motion.
    if ((reduced && !gliding) || target === start || !duration) return finish();
    const since = window.performance.now();
    const animation = { gliding };
    function tick(now) {
      const t = Math.max(0, (now - since) / duration);
      if (t >= 1 || document.hidden) return finish();
      paint(start + (target - start) * (1 - (1 - t) ** 3));
      animation.id = requestAnimationFrame(tick);
    }
    animation.id = requestAnimationFrame(tick);
    frame.current = animation;
  }

  useEffect(() => {
    if (!window.IntersectionObserver) {
      setVisible(true);
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(track.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (reduced || !visible) settle(Math.round(position.current), 0);
    return stop;
  }, [reduced, visible, allowGlide]);

  useEffect(() => {
    if (!visible || reduced || paused || hovered) return undefined;
    const timer = window.setInterval(() => {
      if (!document.hidden && !gesture.current && frame.current === null) {
        settle(Math.round(position.current) + 1, motion.advance);
      }
    }, 3800);
    return () => window.clearInterval(timer);
  }, [visible, reduced, paused, hovered]);

  function begin(event) {
    if (event.button !== 0 || event.isPrimary === false || gesture.current) return;
    // A tap during a fling is a brake, not a request to open a moving cover.
    blockClick.current = !!frame.current?.gliding;
    stop();
    const button = event.target.closest('button');
    (button || track.current).setPointerCapture?.(event.pointerId);
    gesture.current = {
      id: event.pointerId, start: position.current, x: event.clientX, y: event.clientY,
      pitch: Math.max(1, track.current.firstElementChild.offsetWidth * 1.15),
      samples: [{ x: event.clientX, time: event.timeStamp }],
    };
  }

  function move(event) {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = drag.x - event.clientX;
    if (!drag.active) {
      if (Math.abs(dx) < Math.max(dragThreshold, Math.abs(event.clientY - drag.y))) return;
      drag.active = true;
      blockClick.current = true;
      setPaused(true);
      track.current.dataset.dragging = 'true';
    }
    paint(drag.start + dx / drag.pitch);
    drag.samples.push({ x: event.clientX, time: event.timeStamp });
    while (drag.samples.length > 2 && event.timeStamp - drag.samples[0].time > sampleWindow) {
      drag.samples.shift();
    }
  }

  function end(event) {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId) return;
    const released = event.type === 'pointerup';
    if (released && event.clientX !== drag.samples.at(-1).x) move(event);
    gesture.current = null;
    delete track.current.dataset.dragging;
    const here = position.current;
    const glide = drag.active && released && allowGlide ? release(drag, here, event.timeStamp) : null;
    if (glide) settle(glide.target, glide.duration, true);
    else settle(Math.round(here), motion.snap);
  }

  function navigate(event, index) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next = index + (event.key === 'ArrowRight' ? 1 : -1);
    settle(next + count * Math.round((position.current - index) / count), motion.snap);
    track.current.children[(next + count) % count].focus({ preventScroll: true });
  }

  return {
    center, navigate,
    trackProps: {
      ref: track,
      onPointerDown: begin, onPointerMove: move, onPointerUp: end,
      onPointerCancel: end, onLostPointerCapture: end,
      onPointerEnter: (event) => { if (event.pointerType === 'mouse') setHovered(true); },
      onPointerLeave: (event) => { if (event.pointerType === 'mouse') setHovered(false); },
      onFocus: () => setPaused(true),
      onClickCapture: (event) => {
        if (blockClick.current && event.detail !== 0) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
    },
  };
}
