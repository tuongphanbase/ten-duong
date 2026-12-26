// Tạo data/quiz.json từ các tệp dữ liệu đã có (không gọi mạng). Dùng cho trang đố vui.
import { readFile, writeFile } from 'node:fs/promises';
import { buildQuiz } from '../lib.js';

const dir = new URL('../data/', import.meta.url);
const read = async (f) => JSON.parse(await readFile(new URL(f, dir), 'utf8'));
const meta = await read('meta.json');
const people = await read('people.json');
const cities = {};
for (const k of Object.keys(meta.cities)) cities[k] = { name: meta.cities[k].name, streets: (await read(`streets-${k}.json`)).streets };
const quiz = buildQuiz(cities, people);
await writeFile(new URL('quiz.json', dir), JSON.stringify(quiz));
console.log('quiz.json:', quiz.length, 'câu');
