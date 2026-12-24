// Notes in the margin: choose one between hours of the Long Night.
export const MARGINALIA = [
  { id: 'wick', name: 'A Longer Wick', text: 'Your line burns a quarter longer.', max: 3, apply: r => { r.mods.trail *= 1.25; } },
  { id: 'silk', name: 'Silk Thread', text: 'Catch stars from a fifth further away.', max: 2, apply: r => { r.mods.reach *= 1.2; } },
  { id: 'flame', name: 'A Second Flame', text: 'One more flame to lose, and it arrives lit.', max: 3, apply: r => { r.maxFlames++; r.flames++; } },
  { id: 'kindling', name: 'Dry Kindling', text: 'The nova is ready a third sooner.', max: 2, apply: r => { r.mods.charge *= 1.35; } },
  { id: 'sharp', name: 'Sharp Thread', text: 'The thread cuts whatever it sweeps across.', max: 1, apply: r => { r.mods.sharpThread = 1; } },
  { id: 'echo', name: 'Echo', text: 'Every loop closes a second time, larger.', max: 1, apply: r => { r.mods.echo = 1; } },
  { id: 'afterglow', name: 'Afterglow', text: 'Gilded ground stays hot. Nothing crosses it.', max: 1, apply: r => { r.mods.afterglow = 1; } },
  { id: 'blotting', name: 'Blotting Paper', text: 'Ink spreads at a little over half its pace.', max: 1, apply: r => { r.mods.inkRate *= 0.55; } },
  { id: 'mending', name: 'Mending Stroke', text: 'Light three stars at once to regain a flame.', max: 1, apply: r => { r.mods.mending = 1; } },
  { id: 'lull', name: 'Lullaby', text: 'Everything in the ink moves a fifth slower.', max: 2, apply: r => { r.mods.foeSpeed *= 0.8; } },
  { id: 'phoenix', name: 'Phoenix Ash', text: 'Once, when you go out, you do not.', max: 1, apply: r => { r.mods.phoenix += 1; } },
  { id: 'heavy', name: 'Heavy Gold', text: 'Everything you gild is worth half as much again.', max: 3, apply: r => { r.mods.value *= 1.5; } },
  { id: 'tail', name: "Comet's Tail", text: 'Fly and swing a tenth faster.', max: 2, apply: r => { r.mods.speed *= 1.1; } },
  { id: 'magnet', name: 'Lodestone Dust', text: 'Gold leaf drifts to you from twice as far.', max: 1, apply: r => { r.mods.magnet *= 2; } },
];

/** Some sparks are born with a gift. Never offer a note that would do nothing. */
function idle(run, note) {
  const r = { mods: { ...run.mods }, flames: run.flames, maxFlames: run.maxFlames }, was = JSON.stringify(r);
  note.apply(r); return JSON.stringify(r) === was;
}
export function offerNotes(run, rng, n = 3) {
  const open = MARGINALIA.filter(m => (run.notes[m.id] || 0) < m.max && !idle(run, m));
  return rng.shuffle(open).slice(0, n);
}
export function takeNote(run, note) {
  run.notes[note.id] = (run.notes[note.id] || 0) + 1;
  note.apply(run);
}
