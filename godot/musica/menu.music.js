// Menú: calma de sierra al amanecer. Re dórico, 84 ppm.
import { chord, note, rand, song, sound, stack } from "walzerjs";
const c = "<Dm9 G7 Cmaj7 Am7 Dm9 Bbmaj7 F Am7>";
const pad = chord(c).voicing().sound("supersaw").lpf(900).adsr(0.6, 0.4, 0.8, 1).gain(0.1).room(0.6);
const guitarra = chord(c).voicing().arp("0 2 1 3 2 1 3 2").sound("keys").gain(0.085).room(0.4).nudge(rand.range(0, 0.012));
const bajo = chord(c).rootNotes(2).struct("x ~ ~ x ~ ~ x ~").sound("bass").gain(0.2);
const melodia = note("<[a4@3 f4] [g4@2 b4 d5] [e5@3 d5] [c5@2 ~ a4] [f4 a4 d5@2] [c5@3 bb4] [a4@2 c5@2] [e4@3 ~]>").sound("triangle").gain(0.11).room(0.5).delay(0.25).during("8-16");
const bombo = sound("bd ~ ~ bd ~ ~ bd ~").gain(0.4).during("4-16");
const aro = sound("~ rim ~ rim").gain(0.22).room(0.25).during("4-16");
const shaker = sound("hh*8").velocity("[.7 .35]*4").gain(0.22).pan(0.6).during("8-16");
export default song({ title: "Amanece en el puerto", bpm: 84, bars: 16, seed: 3 }, { pad, guitarra, bajo, melodia, bombo, aro, shaker });
