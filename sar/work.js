import { run } from './jobs.js';

const latest = new Map();
onmessage = ({ data }) => { latest.set(data.name, data.id); run(data, (m) => postMessage(m), () => latest.get(data.name) !== data.id); };
