export const DPR = 3;
export const layerKey = l => l.site === 'generic'
  ? `g_${Math.round(l.y * DPR)}`
  : `r_${l.hash}_${Math.round(l.y * DPR)}_${Math.round(l.vt * 1000)}_${l.form || 'x'}_${l.press ? 1 : 0}`;
