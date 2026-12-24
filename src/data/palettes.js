// Each book is a different pigment with a different metal leaf.
// Colours are sRGB hex; the renderer converts them to linear light.
export const PALETTES = {
  indigo:    { page: '#2a4180', stain: '#141f4a', line: '#8fa3dc', leaf: '#f0b440', ink: '#04050c', ember: '#ffb14a', ambient: 0.62, text: '#f3e8cd', accent: '#f2c25b', pale: false },
  verdigris: { page: '#1f6f63', stain: '#0b3a3c', line: '#8fd0b8', leaf: '#eb9a5e', ink: '#030908', ember: '#ffc06a', ambient: 0.62, text: '#f2ecd6', accent: '#f4ad74', pale: false },
  cinnabar:  { page: '#83382b', stain: '#421517', line: '#e8a88c', leaf: '#f5cf74', ink: '#0a0304', ember: '#ffd88a', ambient: 0.62, text: '#f8ead2', accent: '#f8d284', sat: 0.86, pale: false },
  bone:      { page: '#cdbf9f', stain: '#a38d68', line: '#4b3a2a', leaf: '#d08a1e', ink: '#07060a', ember: '#ff7a2a', ambient: 0.74, text: '#2a1d14', accent: '#8a4d08', pale: true },
  lampblack: { page: '#2c2739', stain: '#110e1c', line: '#8d86ad', leaf: '#cfd6e4', ink: '#010103', ember: '#ffbe73', ambient: 0.58, text: '#ece8f4', accent: '#d5dbea', pale: false },
  dawn:      { page: '#b8655a', stain: '#4d3563', line: '#f7d3b0', leaf: '#ffd98a', ink: '#0b0612', ember: '#fff0c0', ambient: 0.74, text: '#fff3e0', accent: '#ffe0a0', pale: false },
};
