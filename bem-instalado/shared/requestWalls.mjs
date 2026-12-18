// Uma parede por linha do orçamento. Nunca tente deduzir dimensões do texto de pedidos antigos.
const number = (input, integer = false) => {
  if (input == null || (typeof input === 'string' && !input.trim())) return null;
  if (!['number', 'string'].includes(typeof input)) return NaN;
  const raw = String(input).trim().replace(',', '.');
  return (integer ? /^\d+$/ : /^(?:\d+|\d*\.\d{1,2})$/).test(raw) ? Number(raw) : NaN;
};

export function prepareWalls(walls, rooms, { maxEnvironments, maxDimension, maxRolls }) {
  if (!Array.isArray(walls) || !walls.length || walls.length > maxEnvironments ||
      !rooms.length || new Set(rooms).size !== rooms.length ||
      walls.some((wall) => !rooms.includes(wall?.room))) {
    return { error: `Informe de 1 a ${maxEnvironments} paredes nos ambientes selecionados.` };
  }
  const environments = [];
  const lines = [];
  for (const room of rooms) {
    const group = walls.filter((wall) => wall.room === room);
    if (!group.length) return { error: `Informe as medidas ou os rolos de ${room}.` };
    for (const [index, wall] of group.entries()) {
      const name = group.length === 1 ? room : `${room} · Parede ${index + 1}`;
      const width = number(wall.width);
      const height = number(wall.height);
      const rolls = number(wall.rolls, true);
      if (width !== null || height !== null) {
        if (![width, height].every((value) => value >= 0.01 && value <= maxDimension)) {
          return { error: `${name}: informe a largura e a altura entre 0,01 e ${maxDimension} m, com até duas casas decimais.` };
        }
      } else if (rolls === null) {
        return { error: `${name}: informe a largura e a altura ou a quantidade de rolos.` };
      }
      if (rolls !== null && !(rolls >= 1 && rolls <= maxRolls)) {
        return { error: `${name}: informe de 1 a ${maxRolls} rolos, sem casas decimais.` };
      }
      environments.push({ name, width, height, rolls });
      const dimensions = width && `${width.toLocaleString('pt-BR')} m × ${height.toLocaleString('pt-BR')} m`;
      const quantity = rolls && `${rolls} ${rolls === 1 ? 'rolo' : 'rolos'}`;
      lines.push(`${name}: ${[dimensions, quantity].filter(Boolean).join(' · ')}`);
    }
  }
  return { environments, lines };
}
