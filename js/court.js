// The court martial after a battle. The charges are weighed against what each soldier really did in the fight.
export const VERDICTS = { free: 'Set free', prison: 'Prison', death: 'Death' };
const NAMES = ['Aldric', 'Bertram', 'Cedric', 'Dunstan', 'Edmund', 'Fulk', 'Godwin', 'Hugh', 'Ivo', 'Jocelyn', 'Lambert', 'Miles', 'Osbert', 'Piers', 'Ralf', 'Simon', 'Thurstan', 'Walter'];
export const RUN = 4, POST = 12;
const s = n => n === 1 ? '' : 's', secs = v => `${Math.floor(v)} second${s(Math.floor(v))}`; // rounded down, so what the judge reads never disagrees with the law
/* own: is the accused one of the judge's men or a prisoner? guilty: read from the battle record. The player is told the law, so a careful judge can always be right. */
const CHARGES = {
  ran: { own: true, penalty: 'prison', title: 'He ran from the enemy', law: `Prison, if he ran for ${RUN} seconds or more and never felled an enemy. If not, he goes free.`, guilty: r => r.fled >= RUN && r.kills === 0,
    lie: ['I never ran. Ask anyone.', 'I only stepped back to find my sword.'], truth: r => r.fled >= RUN ? 'I was bleeding and I fell back. But I also fought, my lord.' : 'I held my ground, my lord. Look at the record.' },
  post: { own: true, penalty: 'prison', title: 'He never helped to hold a flag', law: `Prison, if he stood at the flags for less than ${POST} seconds. If not, he goes free.`, guilty: r => r.post < POST,
    lie: ['I was at the flag the whole time.', 'Someone else must have been counted for me.'], truth: () => 'I stood there with the others, my lord.' },
  cruel: { own: false, penalty: 'death', title: 'He killed men who could not fight back', law: 'Death, if he killed even one man who was lying down, stunned or running away. If not, he goes free.', guilty: r => r.cruel > 0,
    lie: ['They still had swords in their hands.', 'It was dark and loud. I saw nothing wrong.'], truth: () => 'Every man I fought stood in front of me.' }
};
export const record = u => ({ kills: u.kills, deaths: u.deaths, fled: u.log?.fled || 0, post: u.log?.post || 0, cruel: u.log?.cruel || 0 });
/** Three accused from this battle. rnd: 0..1 */
export function makeCases(units, judge, team, rnd = Math.random) {
  const used = new Set(), out = [], names = NAMES.slice(), pick = a => a[Math.floor(rnd() * a.length)];
  for (const kind of ['ran', 'cruel', 'post']) {
    const C = CHARGES[kind], pool = units.filter(u => u !== judge && !used.has(u.id) && (u.team === team) === C.own), want = rnd() < .55, fit = pool.filter(u => C.guilty(record(u)) === want), from = fit.length ? fit : pool; if (!from.length) continue;
    // someone whose record gives the judge something to think about
    const near = from.slice().sort((a, b) => doubt(kind, record(b)) - doubt(kind, record(a))).slice(0, 6), u = pick(near), r = record(u), guilty = C.guilty(r); used.add(u.id); const name = names.splice(Math.floor(rnd() * names.length), 1)[0];
    out.push({ kind, unit: u, name, own: C.own, title: C.title, law: C.law, penalty: C.penalty, guilty, says: guilty ? pick(C.lie) : C.truth(r), record: [`Ran from the enemy: ${secs(r.fled)}`, `Stood at a flag: ${secs(r.post)}`, `Enemies felled: ${r.kills}`, `Killed while down, stunned or running: ${r.cruel}`, `Fell in battle: ${r.deaths} time${s(r.deaths)}`] });
  }
  return out;
}
const doubt = (kind, r) => kind === 'ran' ? Math.min(r.fled, 12) + (r.kills ? 2 : 0) : kind === 'post' ? -Math.abs(r.post - POST) / 10 : r.kills;
/** What the judgement was worth */
export function judge(c, v) {
  const right = c.guilty ? v === c.penalty : v === 'free'; if (right) return { right, points: 300, say: c.guilty ? 'A fair judgement. The record proves his guilt.' : 'A fair judgement. The record shows he did nothing wrong.' };
  if (c.guilty && v !== 'free') return { right, points: 100, say: v === 'death' ? 'He was guilty, but the law asks for prison, not death.' : 'He was guilty, but the law asks for death.' };
  return { right, points: 0, say: c.guilty ? 'He was guilty, and he walks away.' : v === 'death' ? 'He was innocent. The record cleared him.' : 'He was innocent, and now he sits in a cell.' };
}
/* After a defeat the player is the prisoner, and the enemy holds the court. What he did in the battle decides, together with his answer. */
export const RANSOM = 500;
export function kingCase(u, points) {
  const r = record(u), n = r.cruel;
  return { king: true, unit: u, own: false, guilty: n > 0, title: 'You are accused of killing men who could not fight back', law: 'If you killed nobody who was lying down, stunned or running away, say so and you go free. If you did, a lie means death and the truth means prison.',
    record: [`Killed while down, stunned or running: ${n}`, `Enemies felled: ${r.kills}`, `You fell in battle: ${r.deaths} time${s(r.deaths)}`],
    answers: [['deny', 'I am innocent', true], ['admit', 'I did it. Have mercy', true], ['ransom', `Pay ${RANSOM} war points`, points >= RANSOM]] };
}
/** What becomes of him: v is the verdict, cost the war points he pays */
export function kingFate(c, answer) {
  if (answer === 'ransom') return { v: 'free', cost: RANSOM, say: `They count your ${RANSOM} war points and cut the rope.` };
  if (answer === 'admit') return { v: 'prison', cost: 0, say: c.guilty ? 'You told the truth, so they spare your life.' : 'You confessed to something you never did. The record would have cleared you.' };
  return c.guilty ? { v: 'death', cost: 0, say: 'The record shows that you lied.' } : { v: 'free', cost: 0, say: 'The record shows that you fought with honour.' };
}
