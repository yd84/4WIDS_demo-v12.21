// One classification feeds the instruments and the arrows at the contact patches.
export function forceFeedback(fx, vLong) {
  const visible = Math.abs(fx) >= 0.5;
  const kind = !visible || Math.abs(vLong) < 0.035 ? 0 : fx*vLong > 0 ? 1 : -1;
  return { visible, kind, color: kind === 0 ? '#32433e' : kind > 0 ? '#005e52' : '#803a1d',
    label: kind === 0 ? '纵向力' : kind > 0 ? '牵引力' : '制动力',
    magnitude: visible ? Math.round(Math.abs(fx)) : 0 };
}
