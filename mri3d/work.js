// The page's worker: makes the head's slices and the solids (build.js) off the page's thread.
import { slice, roughHead, patient, solidOf, brainOf, pack, buffersOf } from './build.js';
import { NZ, ALL_ON } from './scan.js';

let slices = null, head = null;
const send = (what, vol, more = {}) => { const v = pack(vol); postMessage({ what, vol: v, ...more }, buffersOf(v)); };

onmessage = ({ data }) => {
  if (data.what === 'start') {
    send('patient', patient());
    send('rough', roughHead());
    slices = Array.from({ length: NZ }, (_, k) => slice(k));
    postMessage({ what: 'slices', slices });
    head = solidOf(slices, ALL_ON);
    const brain = brainOf(head);
    postMessage({ what: 'head', vol: pack(head) });
    send('brain', brain);
  }
  if (data.what === 'solid') send('solid', solidOf(slices, data.on), { key: data.key });
};
