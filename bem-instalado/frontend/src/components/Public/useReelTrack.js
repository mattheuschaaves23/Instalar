import { useEffect, useRef, useState } from 'react';

const dragThreshold = 6;
const sampleWindow = 100; // ms: only the final flick should affect the release.
const motion = { snap: 220, advance: 850, glide: 810, maxTravel: 5 };

export function useReelTrack(count, reduced, paused, setPaused) {
  const track = useRef(null);
  const gesture = useRef(null);
  const blockClick = useRef(false);
  const position = useRef(0);
  const frame = useRef(null);
  const [center, setCenter] = useState(0);
  const [visible, setVisible] = useState(false);
  const [hovered, setHovered] = useState(false);

  function stop() {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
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

  function settle(target, duration) {
    stop();
    const start = position.current;
    const end = ((target % count) + count) % count;
    setCenter(end);
    function finish() {
      paint(end);
      frame.current = null;
    }
    if (reduced || target === start || !duration) return finish();
    const since = window.performance.now();
    function tick(now) {
      const t = Math.max(0, (now - since) / duration);
      if (t >= 1 || document.hidden) return finish();
      paint(start + (target - start) * (1 - (1 - t) ** 3));
      frame.current = requestAnimationFrame(tick);
    }
    frame.current = requestAnimationFrame(tick);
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
  }, [reduced, visible]);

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
    stop();
    blockClick.current = false;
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
    gesture.current = null;
    delete track.current.dataset.dragging;
    const here = position.current;
    let target = Math.round(here);
    let duration = motion.snap;
    if (drag.active && event.type === 'pointerup' && !reduced) {
      const first = drag.samples[0];
      const last = drag.samples.at(-1);
      const elapsed = Math.max(16, event.timeStamp - first.time);
      const velocity = (first.x - event.clientX) / drag.pitch / elapsed;
      if (event.timeStamp - last.time < sampleWindow && Math.abs(velocity) > 0.001) {
        // The initial slope of the cubic ease-out is 3. Match it to release speed.
        const travel = Math.min(motion.maxTravel, Math.abs(velocity) * motion.glide / 3);
        target = Math.round(here + Math.sign(velocity) * travel);
        duration = Math.max(motion.snap, Math.min(1000, 3 * Math.abs((target - here) / velocity)));
      }
    }
    settle(target, duration);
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
