const express = require('express');
const cors = require('cors');
const fs = require('fs');
const app = express();

app.use(cors());
app.use(express.json());

const DB_FILE = './database.json';

const START_STATE = {
    hp: 100, food: 10, water: 10,
    inventory: { cannedFood: 3, waterBottle: 3, medkit: 0 },
    scrap: 0, coins: 20, weapon: 'fists',
    hasWeapons: { fists: true, knife: false, pistol: false, shotgun: false },
    level: 1, xp: 0, nextLevelXp: 100, damageBonus: 0,
    totalKills: 0, totalExplores: 0, totalScrap: 0, totalMedkits: 0,
    achievements: {},
    armor: {
        unlockedOrder: 0,
        helmet: { owned: false, durability: 100 },
        chestplate: { owned: false, durability: 100 },
        leggings: { owned: false, durability: 100 },
        boots: { owned: false, durability: 100 }
    },
    bunker: { level: 1, foodGen: 0, waterGen: 0, medBay: 0, storage: 0 }
};

const loadGame = () => {
    try {
        if (fs.existsSync(DB_FILE)) {
            const data = fs.readFileSync(DB_FILE, 'utf8');
            console.log("💾 Данные загружены!");
            const parsed = JSON.parse(data);
            if (!parsed.player.armor) parsed.player.armor = START_STATE.armor;
            if (!parsed.player.bunker) parsed.player.bunker = START_STATE.bunker;
            if (!parsed.player.achievements) parsed.player.achievements = {};
            if (!parsed.player.totalKills) parsed.player.totalKills = 0;
            if (!parsed.player.totalExplores) parsed.player.totalExplores = 0;
            if (!parsed.player.totalScrap) parsed.player.totalScrap = 0;
            if (!parsed.player.totalMedkits) parsed.player.totalMedkits = 0;
            return parsed;
        }
    } catch (e) { console.error("Ошибка загрузки:", e); }
    
    console.log("🆕 Новый профиль создан!");
    return { player: JSON.parse(JSON.stringify(START_STATE)), zombie: null, exploreCooldown: 0 };
};

const saveGame = () => {
    try {
        fs.writeFileSync(DB_FILE, JSON.stringify(gameState, null, 2));
    } catch (e) { console.error("Ошибка сохранения:", e); }
};

let gameState = loadGame();

const WEAPONS = {
    fists: { dmg: [8, 15], price: 0 },
    knife: { dmg: [20, 30], price: 100 },
    pistol: { dmg: [40, 55], price: 350 },
    shotgun: { dmg: [70, 100], price: 800 }
};

const ZOMBIE_TYPES = {
    RUNNER: { hp: 30, maxHp: 30, reward: 20, scrapReward: 0, xpReward: 15, damage: 5, image: 'zombie_runner.png' },
    STALKER: { hp: 60, maxHp: 60, reward: 40, scrapReward: 1, xpReward: 25, damage: 3, image: 'zombie_stalker.png' },
    BRUTE: { hp: 150, maxHp: 150, reward: 120, scrapReward: 5, xpReward: 50, damage: 2, image: 'zombie_brute.png' },
    SPITTER: { hp: 45, maxHp: 45, reward: 60, scrapReward: 2, xpReward: 35, damage: 8, image: 'zombie_spitter.png' },
    SCREAMER: { hp: 50, maxHp: 50, reward: 80, scrapReward: 3, xpReward: 40, damage: 4, image: 'zombie_screamer.png' },
    TANK: { hp: 300, maxHp: 300, reward: 500, scrapReward: 10, xpReward: 200, damage: 10, image: 'zombie_tank.png' }
};

const calculateDefense = () => {
    const a = gameState.player.armor;
    let def = 0;
    let pieces = 0;
    if (a.helmet?.owned && a.helmet?.durability > 0) { def += 10; pieces++; }
    if (a.chestplate?.owned && a.chestplate?.durability > 0) { def += 20; pieces++; }
    if (a.leggings?.owned && a.leggings?.durability > 0) { def += 10; pieces++; }
    if (a.boots?.owned && a.boots?.durability > 0) { def += 5; pieces++; }
    if (pieces === 4) def += 10;
    return def;
};

const handleDeath = () => {
    gameState.player = JSON.parse(JSON.stringify(START_STATE));
    gameState.zombie = null;
    gameState.exploreCooldown = 0;
    saveGame();
};

const addXp = (amount) => {
    const p = gameState.player;
    p.xp += amount;
    let up = false;
    while (p.xp >= p.nextLevelXp) {
        p.xp -= p.nextLevelXp;
        p.level++;
        p.nextLevelXp = Math.floor(p.nextLevelXp * 1.5);
        p.damageBonus = (p.level - 1) * 5;
        p.hp = 100;
        up = true;
    }
    return up;
};

const checkAchievements = () => {
    const p = gameState.player;
    if (!p.achievements) p.achievements = {};
    
    const rewards = {
        firstKill: { coins: 100, check: () => (p.totalKills || 0) >= 1 },
        hunter: { coins: 500, check: () => (p.totalKills || 0) >= 10 },
        slayer: { coins: 2000, check: () => (p.totalKills || 0) >= 50 },
        millionaire: { xp: 500, check: () => (p.coins || 0) >= 1000 },
        veteran: { coins: 3000, check: () => (p.level || 1) >= 10 }
    };
    
    let text = "";
    Object.keys(rewards).forEach(key => {
        if (!p.achievements[key] && rewards[key].check()) {
            p.achievements[key] = true;
            const r = rewards[key];
            if (r.coins) p.coins += r.coins;
            if (r.xp) addXp(r.xp);
            text = `🏆 ${key}! +${r.coins || r.xp} ${r.coins ? 'монет' : 'XP'}`;
        }
    });
    return text;
};

setInterval(() => {
    const p = gameState.player;
    if (!p) return;
    
    const medBay = p.bunker?.medBay || 0;
    let bonus = 0;
    if (medBay >= 1) bonus = 0.5;
    if (medBay >= 2) bonus = 1;
    if (medBay >= 3) bonus = 2;
    
    if (p.food > 0 && p.water > 0 && p.hp < 100) {
        p.hp = Math.min(100, p.hp + 1 + bonus);
    } else if (p.food <= 0 || p.water <= 0) {
        p.hp = Math.max(0, p.hp - 1);
        if (p.hp <= 0) handleDeath();
    }
    
    if (p.poisoned > 0) {
        p.hp = Math.max(0, p.hp - 2);
        p.poisoned--;
        if (p.hp <= 0) handleDeath();
    }
}, 1000);

setInterval(() => {
    const p = gameState.player;
    if (!p) return;
    
    p.food = Math.max(0, p.food - 1);
    p.water = Math.max(0, p.water - 1);
    
    const b = p.bunker;
    const maxRes = 10 + (b.storage >= 1 ? 5 : 0) + (b.storage >= 2 ? 10 : 0) + (b.storage >= 3 ? 15 : 0);
    
    if (b.foodGen >= 1) p.food = Math.min(maxRes, p.food + 0.5);
    if (b.foodGen >= 2) p.food = Math.min(maxRes, p.food + 1);
    if (b.foodGen >= 3) p.food = Math.min(maxRes, p.food + 2);
    
    if (b.waterGen >= 1) p.water = Math.min(maxRes, p.water + 0.5);
    if (b.waterGen >= 2) p.water = Math.min(maxRes, p.water + 1);
    if (b.waterGen >= 3) p.water = Math.min(maxRes, p.water + 2);
    
    const a = p.armor;
    ['helmet', 'chestplate', 'leggings', 'boots'].forEach(key => {
        if (a[key]?.owned && a[key]?.durability > 0) {
            a[key].durability = Math.max(0, a[key].durability - 0.5);
        }
    });
    
    saveGame();
}, 15000);

setInterval(() => saveGame(), 30000);

app.get('/status', (req, res) => {
    const cdRemaining = Math.max(0, Math.ceil((gameState.exploreCooldown - Date.now()) / 1000));
    res.json({ player: gameState.player, zombie: gameState.zombie, cdRemaining });
});

app.post('/action', (req, res) => {
    const { type, payload } = req.body;
    const now = Date.now();
    let resultText = "";

    // ВЫЛАЗКА
    if (type === 'explore') {
        if (now < gameState.exploreCooldown) return res.status(400).json({ error: "CD" });
        gameState.exploreCooldown = now + 30000;
        gameState.player.totalExplores = (gameState.player.totalExplores || 0) + 1;
        
        if (Math.random() < 0.30) {
            const r = Math.random();
            let ztype, data;
            if (r < 0.05) { ztype = 'TANK'; data = ZOMBIE_TYPES.TANK; resultText = "💀 ТАНК!"; }
            else if (r < 0.20) { ztype = 'BRUTE'; data = ZOMBIE_TYPES.BRUTE; resultText = "🛑 ТОЛСТЯК!"; }
            else if (r < 0.40) { ztype = 'SPITTER'; data = ZOMBIE_TYPES.SPITTER; resultText = "🧪 ПЛЕВАЛЬЩИК!"; }
            else if (r < 0.60) { ztype = 'SCREAMER'; data = ZOMBIE_TYPES.SCREAMER; resultText = "📢 КРИКУН!"; }
            else if (r < 0.85) { ztype = 'STALKER'; data = ZOMBIE_TYPES.STALKER; resultText = "⚠️ Сталкер."; }
            else { ztype = 'RUNNER'; data = ZOMBIE_TYPES.RUNNER; resultText = "🏃 БЕГУН!"; }
            
            gameState.zombie = { type: ztype, hp: data.hp, maxHp: data.maxHp, reward: data.reward, scrapReward: data.scrapReward, xpReward: data.xpReward, image: data.image, special: data.special };
        } else {
            const lr = Math.random();
            if (lr < 0.30) {
                const fa = Math.floor(Math.random() * 2) + 1;
                gameState.player.inventory.cannedFood += fa;
                const sa = Math.floor(Math.random() * 3) + 1;
                gameState.player.scrap += sa;
                gameState.player.totalScrap = (gameState.player.totalScrap || 0) + sa;
                resultText = `🍱 Консервы (${fa}) + хлам (${sa})`;
            } else if (lr < 0.60) {
                const wa = Math.floor(Math.random() * 2) + 1;
                gameState.player.inventory.waterBottle += wa;
                const sa = Math.floor(Math.random() * 3) + 1;
                gameState.player.scrap += sa;
                gameState.player.totalScrap = (gameState.player.totalScrap || 0) + sa;
                resultText = `🥤 Вода (${wa}) + хлам (${sa})`;
            } else if (lr < 0.80) {
                const sc = Math.floor(Math.random() * 5) + 3;
                gameState.player.scrap += sc;
                gameState.player.totalScrap = (gameState.player.totalScrap || 0) + sc;
                resultText = `🔧 Хлам (${sc})`;
            } else if (lr < 0.90) {
                const ca = Math.floor(Math.random() * 40) + 20;
                gameState.player.coins += ca;
                resultText = `💰 ${ca} кредитов`;
            } else {
                gameState.player.inventory.medkit++;
                gameState.player.scrap += Math.floor(Math.random() * 2) + 1;
                resultText = "💉 Аптечка!";
            }
        }
    }

    // БОЙ с QTE
    if (type === 'attack' && gameState.zombie) {
        const success = payload?.success !== false;
        const perfect = payload?.perfect || false;
        
        if (!success) {
            let zDmg = ZOMBIE_TYPES[gameState.zombie.type]?.damage || 5;
            const def = calculateDefense();
            const reducedDmg = Math.max(1, Math.floor(zDmg * (1 - def / 100)));
            gameState.player.hp -= reducedDmg;
            
            if (gameState.player.hp <= 0) {
                handleDeath();
                resultText = "☠️ ПРОМАХ! Тебя сожрали!";
            } else {
                resultText = `❌ ПРОМАХ! Зомби атакует: -${reducedDmg} HP`;
            }
        } else {
            const wpn = WEAPONS[gameState.player.weapon] || WEAPONS.fists;
            const baseDmg = Math.floor(Math.random() * (wpn.dmg[1] - wpn.dmg[0] + 1)) + wpn.dmg[0];
            let dmg = baseDmg + (gameState.player.damageBonus || 0);
            
            if (perfect) dmg *= 2;
            
            let zDmg = ZOMBIE_TYPES[gameState.zombie.type]?.damage || 5;
            const def = calculateDefense();
            const reducedDmg = Math.max(1, Math.floor(zDmg * (1 - def / 100)));
            
            gameState.zombie.hp -= dmg;
            gameState.player.hp -= reducedDmg;
            
            if (gameState.zombie.type === 'SPITTER') gameState.player.poisoned = 5;
            
            ['helmet', 'chestplate', 'leggings', 'boots'].forEach(key => {
                if (gameState.player.armor[key]?.owned && gameState.player.armor[key]?.durability > 0) {
                    gameState.player.armor[key].durability = Math.max(0, gameState.player.armor[key].durability - 0.3);
                }
            });
            
            if (gameState.player.hp <= 0) {
                handleDeath();
                resultText = "☠️ ТЕБЯ СОЖРАЛИ!";
            } else if (gameState.zombie.hp <= 0) {
                gameState.player.coins += gameState.zombie.reward || 0;
                gameState.player.scrap += gameState.zombie.scrapReward || 0;
                gameState.player.totalKills = (gameState.player.totalKills || 0) + 1;
                const xpGained = gameState.zombie.xpReward || 0;
                const leveledUp = addXp(xpGained);
                resultText = perfect ? '💥 ИДЕАЛЬНЫЙ УДАР! ' : '';
                resultText += `💀 ${gameState.zombie.type} УБИТ! +${gameState.zombie.reward}💰 +${xpGained}XP`;
                if (leveledUp) resultText += ` | 🎉 LEVEL UP! ${gameState.player.level} ур.`;
                gameState.zombie = null;
            } else {
                resultText = perfect ? `💥 ИДЕАЛЬНЫЙ УДАР! -${dmg} | Укус: -${reducedDmg} (🛡️${def}%)` : `⚔️ Урон: -${dmg} | Укус: -${reducedDmg} (🛡️${def}%)`;
            }
        }
    }

    // ИСПОЛЬЗОВАНИЕ ПРЕДМЕТОВ
    if (type === 'use') {
        const p = gameState.player;
        const maxRes = 10 + (p.bunker?.storage >= 1 ? 5 : 0) + (p.bunker?.storage >= 2 ? 10 : 0) + (p.bunker?.storage >= 3 ? 15 : 0);
        if (payload.itemId === 'cannedFood' && p.inventory.cannedFood > 0) {
            p.food = Math.min(maxRes, p.food + 5);
            p.hp = Math.min(100, p.hp + 20);
            p.inventory.cannedFood--;
            resultText = "🍱 Поел (+5 еды, +20 HP)";
        } else if (payload.itemId === 'waterBottle' && p.inventory.waterBottle > 0) {
            p.water = Math.min(maxRes, p.water + 5);
            p.inventory.waterBottle--;
            resultText = "🥤 Попил (+5 воды)";
        } else if (payload.itemId === 'medkit' && p.inventory.medkit > 0) {
            p.hp = Math.min(100, p.hp + 50);
            p.inventory.medkit--;
            p.totalMedkits = (p.totalMedkits || 0) + 1;
            resultText = "💉 Аптечка (+50 HP)";
        }
    }

    // КРАФТ
    if (type === 'craft' && gameState.player.scrap >= 5) {
        gameState.player.scrap -= 5;
        gameState.player.inventory.medkit++;
        resultText = "⚒️ Аптечка собрана!";
    }

    // БРОНЯ
    if (type === 'unlockArmor') {
        const piece = payload.piece;
        const costs = { helmet: 10, chestplate: 15, leggings: 10, boots: 8 };
        const orders = { helmet: 1, chestplate: 2, leggings: 3, boots: 4 };
        if (gameState.player.armor.unlockedOrder === orders[piece] - 1 && gameState.player.scrap >= costs[piece]) {
            gameState.player.scrap -= costs[piece];
            gameState.player.armor[piece] = { owned: true, durability: 100 };
            gameState.player.armor.unlockedOrder = orders[piece];
            resultText = `🔓 ${piece} открыт!`;
        }
    }

    if (type === 'repairArmor') {
        const piece = payload.piece;
        const costs = { helmet: 3, chestplate: 5, leggings: 3, boots: 2 };
        if (gameState.player.armor[piece]?.owned && gameState.player.scrap >= costs[piece]) {
            gameState.player.scrap -= costs[piece];
            gameState.player.armor[piece].durability = Math.min(100, gameState.player.armor[piece].durability + 30);
            resultText = `🔧 ${piece} отремонтирован!`;
        }
    }

    // БУНКЕР
    if (type === 'upgradeBunker') {
        const cost = gameState.player.bunker.level * 100;
        if (gameState.player.coins >= cost && gameState.player.bunker.level < 5) {
            gameState.player.coins -= cost;
            gameState.player.bunker.level++;
            resultText = `🏠 Бункер ур.${gameState.player.bunker.level}!`;
        }
    }

    if (type === 'upgradeBunkerModule') {
        const mod = payload.module;
        const costs = { foodGen: [50, 100, 200], waterGen: [50, 100, 200], medBay: [75, 150, 300], storage: [60, 120, 250] };
        const cl = gameState.player.bunker[mod] || 0;
        if (cl < costs[mod].length && gameState.player.coins >= costs[mod][cl]) {
            gameState.player.coins -= costs[mod][cl];
            gameState.player.bunker[mod]++;
            resultText = `🔧 Модуль улучшен!`;
        }
    }

    // ТРЕЙДЕР
    if (type === 'traderBuy') {
        const items = {
            medkit_pack: { cost: 80, give: () => { gameState.player.inventory.medkit += 3; } },
            food_pack: { cost: 50, give: () => { gameState.player.inventory.cannedFood += 5; } },
            water_pack: { cost: 40, give: () => { gameState.player.inventory.waterBottle += 5; } },
            scrap_pack: { cost: 30, give: () => { gameState.player.scrap += 20; } },
            xp_boost: { cost: 200, give: () => { addXp(100); } },
        };
        
        const item = items[payload.item];
        if (item && gameState.player.coins >= item.cost) {
            gameState.player.coins -= item.cost;
            item.give();
            resultText = "🛒 Куплено!";
        }
    }

    if (type === 'traderSell') {
        const items = {
            sell_scrap: { price: 8, take: () => { if (gameState.player.scrap >= 5) { gameState.player.scrap -= 5; return true; } return false; }},
            sell_food: { price: 5, take: () => { if (gameState.player.inventory.cannedFood >= 1) { gameState.player.inventory.cannedFood--; return true; } return false; }},
            sell_water: { price: 4, take: () => { if (gameState.player.inventory.waterBottle >= 1) { gameState.player.inventory.waterBottle--; return true; } return false; }},
            sell_medkit: { price: 15, take: () => { if (gameState.player.inventory.medkit >= 1) { gameState.player.inventory.medkit--; return true; } return false; }},
        };
        
        const item = items[payload.item];
        if (item && item.take()) {
            gameState.player.coins += item.price;
            resultText = `💰 Продано! +${item.price} монет`;
        }
    }

    // МАГАЗИН ОРУЖИЯ
    if (type === 'buy') {
        const price = WEAPONS[payload.item]?.price || 0;
        if (gameState.player.coins >= price) {
            gameState.player.coins -= price;
            gameState.player.hasWeapons[payload.item] = true;
            resultText = `🛒 ${payload.item} куплен!`;
        }
    }
    
    if (type === 'weapon') {
        gameState.player.weapon = payload.type;
        resultText = `🔫 ${payload.type} экипирован!`;
    }

    const achText = checkAchievements();
    if (achText) resultText += ` | ${achText}`;

    saveGame();
    
    const cdRem = Math.max(0, Math.ceil((gameState.exploreCooldown - Date.now()) / 1000));
    res.json({ player: gameState.player, zombie: gameState.zombie, result: resultText, cdRemaining: cdRem });
});

app.listen(process.env.PORT || 3000, () => console.log('✅ Сервер готов!'));