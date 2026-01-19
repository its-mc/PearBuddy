import fs from 'fs';
import path from 'path';

const DATA_DIR = './data';
const DB_FILE = path.join(DATA_DIR, 'users.json');

// Ensure DB exists
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);
if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, JSON.stringify({}));

export const db = {
    get: (userId) => {
        try {
            const data = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
            return data[userId];
        } catch (e) {
            return null;
        }
    },
    set: (userId, agentData) => {
        const data = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
        data[userId] = agentData;
        fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
    }
};
