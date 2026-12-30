// Tramo: electrónica de carreras que no tapa al copiloto ni al motor. Mi menor, 132 ppm.
import { chord, note, rand, saw, song, sound } from "walzerjs";
const c = "<Em Em C D Em Em Am B7>";
const bombo = sound("bd*4").gain(0.75);
const caja = sound("~ sd ~ sd").gain(0.45).room(0.15).during("4-32");
const platos = sound("[~ hh]*4").gain(0.4).pan(0.58).during("4-32");
const semis = sound("hh*16").velocity("[.5 .25 .4 .25]*4").gain(0.2).pan(0.42).during("8-16 20-32");
const bajo = chord(c).rootNotes(1).struct("[x ~ x x]*4").sound("sawtooth").lpf(saw.slow(16).range(260, 900)).lpq(4).adsr(0.004, 0.12, 0.35, 0.05).gain(0.3).duck(0.45, 0.14);
const arpegio = chord(c).voicing().arp("0 2 1 3 2 0 3 1 0 2 3 1 2 0 1 3").sound("sawtooth").unison(2).detune(0.1).lpf(saw.slow(32).range(900, 3400)).adsr(0.004, 0.13, 0.1, 0.08).gain(0.13).delay(0.25).room(0.25).pan(0.4).duck(0.3).during("8-32");
const cuerdas = chord(c).voicing().sound("supersaw").lpf(1800).adsr(0.3, 0.3, 0.8, 0.5).gain(0.09).room(0.5).duck(0.5).during("16-32");
const guia = note("<[e5@3 g5] [b4@2 d5 e5] [g5@2 e5@2] [f#5@3 d5] [e5 g5 b5@2] [a5@2 g5 e5] [c5@2 e5 a5] [b5@3 a5]>").sound("sawtooth").unison(2).detune(0.08).lpf(2800).adsr(0.03, 0.2, 0.7, 0.25).gain(0.12).delay(0.3).room(0.35).during("16-32");
const palmas = sound("~ cp ~ cp").gain(0.25).room(0.3).during("16-32");
const redoble = sound("sd*16").velocity("[.2 .3 .4 .5]").gain(0.3).during("15.5-16 31.5-32");
export default song({ title: "A fondo", bpm: 132, bars: 32, seed: 7 }, { bombo, caja, platos, semis, bajo, arpegio, cuerdas, guia, palmas, redoble });
