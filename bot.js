const TelegramBot = require('node-telegram-bot-api');
const sqlite3 = require('sqlite3').verbose();
const fs = require('fs');

// ========== КОНФИГУРАЦИЯ ==========
const TOKEN = '8720034611:AAGjdi7KNNzprU7O_2okPgG24GeXkDiDQTk';
const GROUP_ID = -1003968060774;
const CARD_NUMBER = '2200-7019-6378-2195';
const PROMO = 3;

const ADMINS = [5948720542, 8414002180];
const ADMIN_USERNAMES = ['kodanovtop'];

const ADMIN_PRICES = {1:60,2:120,3:200,4:250,5:300,6:400,7:520,8:650,9:780,10:900,11:1100,12:1300};

const TOPICS = {
    admin: 62,
    donate: 64,
    jbox: 63,
    logs: 84
};

// ========== БАЗА ДАННЫХ ==========
const db = new sqlite3.Database('./shop.db');

db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_number INTEGER UNIQUE,
        user_id INTEGER,
        user_name TEXT,
        username TEXT,
        nickname TEXT,
        type TEXT,
        item TEXT,
        quantity INTEGER,
        price INTEGER,
        photo_id TEXT,
        message_id INTEGER,
        topic_id INTEGER,
        status TEXT DEFAULT 'waiting',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        completed_at DATETIME
    )`);
    
    db.run(`CREATE TABLE IF NOT EXISTS users (
        user_id INTEGER PRIMARY KEY,
        user_name TEXT,
        username TEXT,
        nickname TEXT,
        total_spent INTEGER DEFAULT 0
    )`);
    
    db.run(`CREATE TABLE IF NOT EXISTS logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        action TEXT,
        admin_id INTEGER,
        admin_name TEXT,
        admin_username TEXT,
        user_id INTEGER,
        user_name TEXT,
        user_username TEXT,
        order_number INTEGER,
        details TEXT,
        photo_id TEXT,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    
    db.run(`CREATE TABLE IF NOT EXISTS reviews (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        user_name TEXT,
        username TEXT,
        order_number INTEGER,
        rating INTEGER,
        comment TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    
    db.run(`CREATE TABLE IF NOT EXISTS news (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT,
        content TEXT,
        photo_id TEXT,
        created_by INTEGER,
        created_by_name TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    
    console.log('✅ База данных готова');
});

// ========== СОЗДАНИЕ БОТА ==========
const bot = new TelegramBot(TOKEN, { polling: true });
const userStates = new Map();

console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log('🚀 JOLIS БОТ ЗАПУЩЕН');
console.log(`💳 Карта: ${CARD_NUMBER}`);
console.log(`🎁 Акция: х${PROMO}`);
console.log(`👑 Админы: ${ADMINS.join(', ')}`);
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

// ========== ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ ==========
function isAdmin(userId, username) {
    return ADMINS.includes(userId) || (username && ADMIN_USERNAMES.includes(username.toLowerCase()));
}

function getUserMention(userId, userName, username = null) {
    if (username) {
        return `<a href="tg://user?id=${userId}">${userName} (@${username})</a>`;
    }
    return `<a href="tg://user?id=${userId}">${userName}</a>`;
}

function getNextOrderNumber() {
    return new Promise((resolve) => {
        db.get("SELECT MAX(order_number) as max FROM orders", (err, row) => {
            resolve((row?.max || 0) + 1);
        });
    });
}

// ========== ЛОГГИРОВАНИЕ В ТЕМУ ЛОГОВ ==========
async function sendToLogs(action, adminId, adminName, adminUsername, userId, userName, userUsername, orderNumber, details, photoId = null) {
    const userMention = userId ? getUserMention(userId, userName || 'Неизвестно', userUsername) : 'Система';
    const adminMention = adminId ? getUserMention(adminId, adminName || 'Система', adminUsername) : 'Система';
    
    let message = `📋 <b>${action}</b>\n\n`;
    message += `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
    if (adminId) message += `👤 <b>Админ:</b> ${adminMention}\n`;
    if (userId) message += `👤 <b>Клиент:</b> ${userMention}\n`;
    if (orderNumber) message += `🎫 <b>Заказ:</b> #${orderNumber}\n`;
    message += `📝 <b>Детали:</b> ${details}\n`;
    message += `🕐 <b>Время:</b> ${new Date().toLocaleString()}\n`;
    message += `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`;
    
    try {
        if (photoId) {
            await bot.sendPhoto(GROUP_ID, photoId, {
                message_thread_id: TOPICS.logs,
                caption: message,
                parse_mode: 'HTML'
            });
        } else {
            await bot.sendMessage(GROUP_ID, message, {
                message_thread_id: TOPICS.logs,
                parse_mode: 'HTML'
            });
        }
    } catch(e) {}
    
    db.run(`INSERT INTO logs (action, admin_id, admin_name, admin_username, user_id, user_name, user_username, order_number, details, photo_id) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [action, adminId || 0, adminName || 'Система', adminUsername || null, userId || 0, userName || null, userUsername || null, orderNumber || null, details, photoId || null]);
}

// ========== КНОПКИ ДЛЯ АДМИНА ==========
function getAdminButtons(orderNumber, status = 'waiting') {
    if (status === 'processing') {
        return {
            inline_keyboard: [
                [
                    { text: '✅ ВЫДАТЬ ТОВАР', callback_data: `complete_${orderNumber}` },
                    { text: '💬 ОТВЕТИТЬ', callback_data: `reply_${orderNumber}` }
                ],
                [
                    { text: '❌ ОТМЕНИТЬ', callback_data: `cancel_${orderNumber}` }
                ]
            ]
        };
    }
    return {
        inline_keyboard: [
            [
                { text: '✅ ПРИНЯТЬ В РАБОТУ', callback_data: `accept_${orderNumber}` },
                { text: '💬 ОТВЕТИТЬ', callback_data: `reply_${orderNumber}` }
            ],
            [
                { text: '❌ ОТМЕНИТЬ', callback_data: `cancel_${orderNumber}` }
            ]
        ]
    };
}

// ========== ОТПРАВКА ЗАКАЗА В ГРУППУ ==========
async function sendOrderToGroup(orderNumber, order) {
    let topicId;
    let topicName;
    if (order.type === 'admin') {
        topicId = TOPICS.admin;
        topicName = '👑 АДМИНКИ';
    } else if (order.type === 'donate') {
        topicId = TOPICS.donate;
        topicName = '🎁 ДОНАТ';
    } else {
        topicId = TOPICS.jbox;
        topicName = '📦 J-BOX';
    }
    
    const userMention = getUserMention(order.user_id, order.user_name, order.username);
    
    const message = 
        `🆕 <b>НОВЫЙ ЗАКАЗ #${orderNumber}</b>\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `👤 <b>Клиент:</b> ${userMention}\n` +
        `🎮 <b>Ник:</b> ${order.nickname}\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `📦 <b>Тип:</b> ${topicName}\n` +
        `📝 <b>Товар:</b> ${order.item}\n` +
        `🔢 <b>Количество:</b> ${order.quantity}\n` +
        `💰 <b>Сумма:</b> ${order.price}₽\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `🕐 <b>Время:</b> ${new Date().toLocaleString()}\n\n` +
        `📷 <b>ЧЕК ОПЛАТЫ:</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `💳 <b>Оплата на карту:</b> ${CARD_NUMBER}`;
    
    let sentMessage;
    if (order.photo_id) {
        sentMessage = await bot.sendPhoto(GROUP_ID, order.photo_id, {
            message_thread_id: topicId,
            caption: message,
            parse_mode: 'HTML',
            reply_markup: getAdminButtons(orderNumber)
        });
    } else {
        sentMessage = await bot.sendMessage(GROUP_ID, message, {
            message_thread_id: topicId,
            parse_mode: 'HTML',
            reply_markup: getAdminButtons(orderNumber)
        });
    }
    
    db.run(`UPDATE orders SET message_id = ?, topic_id = ? WHERE order_number = ?`, 
           [sentMessage.message_id, topicId, orderNumber]);
    
    await sendToLogs('НОВЫЙ ЗАКАЗ', 0, 'Система', null, order.user_id, order.user_name, order.username, orderNumber, `${order.item}, ${order.price}₽`, order.photo_id);
}

// ========== ОБНОВЛЕНИЕ КНОПОК ==========
async function updateOrderButtons(orderNumber, status) {
    db.get(`SELECT message_id FROM orders WHERE order_number = ?`, [orderNumber], async (err, order) => {
        if (err || !order || !order.message_id) return;
        try {
            await bot.editMessageReplyMarkup(getAdminButtons(orderNumber, status), {
                chat_id: GROUP_ID,
                message_id: order.message_id
            });
        } catch(e) {}
    });
}

// ========== ОТПРАВКА УВЕДОМЛЕНИЯ В ТЕМУ ==========
async function sendNotificationToOrderTopic(orderNumber, userName, username, message, photoId = null) {
    db.get(`SELECT topic_id FROM orders WHERE order_number = ?`, [orderNumber], async (err, order) => {
        if (err || !order || !order.topic_id) return;
        const userMention = getUserMention(0, userName, username);
        const msg = `💬 <b>Сообщение от клиента</b>\n👤 ${userMention}\n\n📝 ${message}`;
        try {
            if (photoId) {
                await bot.sendPhoto(GROUP_ID, photoId, {
                    message_thread_id: order.topic_id,
                    caption: msg,
                    parse_mode: 'HTML'
                });
            } else {
                await bot.sendMessage(GROUP_ID, msg, {
                    message_thread_id: order.topic_id,
                    parse_mode: 'HTML'
                });
            }
        } catch(e) {}
    });
}

// ========== СОЗДАНИЕ ЗАКАЗА ==========
async function createOrder(userId, userName, username, nickname, type, item, quantity, price, photoId) {
    const orderNumber = await getNextOrderNumber();
    
    await db.run(`INSERT INTO orders (order_number, user_id, user_name, username, nickname, type, item, quantity, price, photo_id, status) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'waiting')`,
            [orderNumber, userId, userName, username, nickname, type, item, quantity, price, photoId]);
    
    await db.run(`INSERT OR REPLACE INTO users (user_id, user_name, username, nickname, total_spent) 
            VALUES (?, ?, ?, ?, COALESCE((SELECT total_spent FROM users WHERE user_id = ?), 0) + ?)`,
            [userId, userName, username, nickname, userId, price]);
    
    const order = { user_id: userId, user_name: userName, username, nickname, type, item, quantity, price, photo_id: photoId };
    await sendOrderToGroup(orderNumber, order);
    
    await bot.sendMessage(userId,
        `✅ <b>ЗАКАЗ #${orderNumber} СОЗДАН!</b>\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `📦 ${item}\n💰 ${price}₽\n🎮 ${nickname}\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `💳 <b>ОПЛАТА:</b> <code>${CARD_NUMBER}</code>\n\n` +
        `⏳ Ожидайте подтверждения!`,
        { parse_mode: 'HTML' }
    );
    
    console.log(`✅ Заказ #${orderNumber} | ${userName} | ${price}₽`);
    return orderNumber;
}

// ========== ОТПРАВКА КЛИЕНТУ ==========
async function sendToUser(userId, message, photoId = null) {
    try {
        if (photoId) {
            await bot.sendPhoto(userId, photoId, { caption: message, parse_mode: 'HTML' });
        } else {
            await bot.sendMessage(userId, message, { parse_mode: 'HTML' });
        }
        return true;
    } catch (err) {
        return false;
    }
}

// ========== РАССЫЛКА НОВОСТЕЙ ==========
async function sendNewsToAll(newsId) {
    db.get(`SELECT * FROM news WHERE id = ?`, [newsId], async (err, news) => {
        if (err || !news) return;
        
        const message = 
            `📢 <b>НОВОСТЬ</b>\n\n` +
            `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
            `📰 <b>${news.title}</b>\n` +
            `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
            `${news.content}\n\n` +
            `🕐 ${news.created_at}\n` +
            `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`;
        
        if (news.photo_id) {
            await bot.sendPhoto(GROUP_ID, news.photo_id, {
                message_thread_id: TOPICS.logs,
                caption: message,
                parse_mode: 'HTML'
            });
        } else {
            await bot.sendMessage(GROUP_ID, message, {
                message_thread_id: TOPICS.logs,
                parse_mode: 'HTML'
            });
        }
        
        db.all(`SELECT user_id FROM users`, [], (err, users) => {
            if (users) {
                users.forEach(user => {
                    setTimeout(() => {
                        if (news.photo_id) {
                            bot.sendPhoto(user.user_id, news.photo_id, { caption: message, parse_mode: 'HTML' }).catch(() => {});
                        } else {
                            bot.sendMessage(user.user_id, message, { parse_mode: 'HTML' }).catch(() => {});
                        }
                    }, 100);
                });
            }
        });
    });
}

// ========== ГЛАВНАЯ КЛАВИАТУРА ==========
function getMainKeyboard(userId, username) {
    const buttons = [
        [{ text: '🛍️ Купить админку' }, { text: '🎁 Купить донат' }],
        [{ text: '📦 J-BOX' }, { text: '📋 Мои заказы' }],
        [{ text: '⭐️ Отзывы' }, { text: '📊 Статистика' }],
        [{ text: '❓ Помощь' }]
    ];
    if (isAdmin(userId, username)) {
        buttons.push([{ text: '👑 АДМИН ПАНЕЛЬ' }]);
    }
    return { keyboard: buttons, resize_keyboard: true };
}

// ========== ОБРАБОТЧИК КОМАНД ==========
bot.onText(/\/start/, (msg) => {
    const userId = msg.from.id;
    const userName = msg.from.first_name;
    const username = msg.from.username;
    bot.sendMessage(msg.chat.id, 
        '🤖 <b>JOLIS BOT</b>\n\n🛍️ Админки | 🎁 Донат x3 | 📦 J-BOX\n\nИспользуйте кнопки!',
        { parse_mode: 'HTML', reply_markup: getMainKeyboard(userId, username) }
    );
});

bot.onText(/\/news/, async (msg) => {
    const userId = msg.from.id;
    const username = msg.from.username;
    if (!isAdmin(userId, username)) {
        await bot.sendMessage(userId, '⛔ Доступ запрещён!');
        return;
    }
    userStates.set(userId, 'waiting_news_title');
    await bot.sendMessage(userId, '📰 <b>СОЗДАНИЕ НОВОСТИ</b>\n\nВведите ЗАГОЛОВОК:', { parse_mode: 'HTML' });
});

// ========== ОСНОВНОЙ ОБРАБОТЧИК ==========
bot.on('message', async (msg) => {
    if (msg.chat.type !== 'private') return;
    
    const userId = msg.from.id;
    const userName = msg.from.first_name;
    const username = msg.from.username;
    const text = msg.text || '';
    const photoId = msg.photo?.[msg.photo.length-1]?.file_id;
    const state = userStates.get(userId);
    
    // СОЗДАНИЕ НОВОСТИ
    if (state === 'waiting_news_title' && isAdmin(userId, username)) {
        userStates.set(userId, 'waiting_news_content');
        userStates.set(`${userId}_news_title`, text);
        await bot.sendMessage(userId, '📝 Введите ТЕКСТ новости:');
        return;
    }
    
    if (state === 'waiting_news_content' && isAdmin(userId, username)) {
        const title = userStates.get(`${userId}_news_title`);
        userStates.set(userId, 'waiting_news_photo');
        userStates.set(`${userId}_news_title`, title);
        userStates.set(`${userId}_news_content`, text);
        await bot.sendMessage(userId, '📷 Отправьте ФОТО (или "пропустить"):');
        return;
    }
    
    if (state === 'waiting_news_photo' && isAdmin(userId, username)) {
        const title = userStates.get(`${userId}_news_title`);
        const content = userStates.get(`${userId}_news_content`);
        const finalPhotoId = (text === 'пропустить' || text === '-') ? null : photoId;
        
        db.run(`INSERT INTO news (title, content, photo_id, created_by, created_by_name) VALUES (?, ?, ?, ?, ?)`,
            [title, content, finalPhotoId, userId, userName], async function(err) {
            if (!err) {
                await bot.sendMessage(userId, `✅ Новость "${title}" создана!`);
                await sendNewsToAll(this.lastID);
                await sendToLogs('СОЗДАНА НОВОСТЬ', userId, userName, username, 0, null, null, null, title, finalPhotoId);
            } else {
                await bot.sendMessage(userId, '❌ Ошибка');
            }
        });
        userStates.delete(userId);
        return;
    }
    
    // ПОКУПКА АДМИНКИ
    if (text === '🛍️ Купить админку') {
        const buttons = [];
        const levels = [1,2,3,4,5,6,7,8,9,10,11,12];
        for (let i = 0; i < levels.length; i += 3) {
            buttons.push([
                { text: `${levels[i]} ур (${ADMIN_PRICES[levels[i]]}₽)`, callback_data: `admin_${levels[i]}` },
                { text: `${levels[i+1]} ур (${ADMIN_PRICES[levels[i+1]]}₽)`, callback_data: `admin_${levels[i+1]}` },
                { text: `${levels[i+2]} ур (${ADMIN_PRICES[levels[i+2]]}₽)`, callback_data: `admin_${levels[i+2]}` }
            ]);
        }
        await bot.sendMessage(userId, '🎮 <b>Выберите уровень:</b>', {
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard: buttons }
        });
        return;
    }
    
    // ПОКУПКА ДОНАТА
    if (text === '🎁 Купить донат') {
        await bot.sendMessage(userId, `🎁 <b>Выберите сумму:</b>\n💰 Акция х${PROMO}!`, {
            parse_mode: 'HTML',
            reply_markup: {
                inline_keyboard: [
                    [{ text: '100₽ (300❤️)', callback_data: 'donate_100' }, { text: '200₽ (600❤️)', callback_data: 'donate_200' }, { text: '500₽ (1500❤️)', callback_data: 'donate_500' }],
                    [{ text: '1000₽ (3000❤️)', callback_data: 'donate_1000' }, { text: '2000₽ (6000❤️)', callback_data: 'donate_2000' }, { text: '5000₽ (15000❤️)', callback_data: 'donate_5000' }],
                    [{ text: '🔢 Своя сумма', callback_data: 'donate_custom' }]
                ]
            }
        });
        return;
    }
    
    // ПОКУПКА J-BOX
    if (text === '📦 J-BOX') {
        await bot.sendMessage(userId, '📦 <b>Выберите количество:</b>\n1 шт = 10₽', {
            parse_mode: 'HTML',
            reply_markup: {
                inline_keyboard: [
                    [{ text: '1 шт (10₽)', callback_data: 'jbox_1' }, { text: '5 шт (50₽)', callback_data: 'jbox_5' }, { text: '10 шт (100₽)', callback_data: 'jbox_10' }],
                    [{ text: '20 шт (200₽)', callback_data: 'jbox_20' }, { text: '50 шт (500₽)', callback_data: 'jbox_50' }, { text: '100 шт (1000₽)', callback_data: 'jbox_100' }],
                    [{ text: '🔢 Своё количество', callback_data: 'jbox_custom' }]
                ]
            }
        });
        return;
    }
    
    // МОИ ЗАКАЗЫ
    if (text === '📋 Мои заказы') {
        db.all(`SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC`, [userId], (err, orders) => {
            if (!orders || orders.length === 0) {
                bot.sendMessage(userId, '📭 Заказов нет.');
            } else {
                let msg = '📋 <b>ВАШИ ЗАКАЗЫ</b>\n\n';
                for (const order of orders) {
                    const statusEmoji = order.status === 'waiting' ? '⏳' : order.status === 'processing' ? '🔄' : order.status === 'completed' ? '✅' : '❌';
                    msg += `${statusEmoji} <b>#${order.order_number}</b> - ${order.price}₽\n   📦 ${order.item}\n   🎮 ${order.nickname}\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
                }
                bot.sendMessage(userId, msg, { parse_mode: 'HTML' });
            }
        });
        return;
    }
    
    // ОТЗЫВЫ
    if (text === '⭐️ Отзывы') {
        db.all(`SELECT * FROM reviews ORDER BY created_at DESC LIMIT 10`, [], (err, reviews) => {
            if (!reviews || reviews.length === 0) {
                bot.sendMessage(userId, '📭 Отзывов пока нет.');
            } else {
                let msg = '⭐️ <b>ОТЗЫВЫ</b>\n\n';
                for (const rev of reviews) {
                    msg += `👤 ${rev.user_name}\n`;
                    if (rev.rating) msg += `⭐️ ${'⭐️'.repeat(rev.rating)}\n`;
                    msg += `💬 "${rev.comment}"\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
                }
                bot.sendMessage(userId, msg, { parse_mode: 'HTML' });
            }
        });
        return;
    }
    
    // СТАТИСТИКА
    if (text === '📊 Статистика') {
        db.get(`SELECT SUM(price) as total, COUNT(*) as count FROM orders WHERE user_id = ? AND status='completed'`, [userId], (err, row) => {
            bot.sendMessage(userId,
                `📊 <b>ВАША СТАТИСТИКА</b>\n\n📦 Заказов: ${row?.count || 0}\n💰 Потрачено: ${row?.total || 0}₽\n🎁 Доната: ${(row?.total || 0) * PROMO}`,
                { parse_mode: 'HTML' }
            );
        });
        return;
    }
    
    // ПОМОЩЬ
    if (text === '❓ Помощь') {
        bot.sendMessage(userId,
            `ℹ️ <b>ПОМОЩЬ</b>\n\n🛍️ Админки - 1-12 уровней\n🎁 Донат - акция х${PROMO}\n📦 J-BOX - 10₽/шт\n\n💳 ${CARD_NUMBER}\n\n❓ @admin`,
            { parse_mode: 'HTML' }
        );
        return;
    }
    
    // АДМИН ПАНЕЛЬ
    if (text === '👑 АДМИН ПАНЕЛЬ' && isAdmin(userId, username)) {
        await bot.sendMessage(userId, '👑 <b>АДМИН ПАНЕЛЬ</b>', {
            parse_mode: 'HTML',
            reply_markup: {
                inline_keyboard: [
                    [{ text: '📊 Статистика', callback_data: 'admin_stats' }],
                    [{ text: '📋 Все заказы', callback_data: 'admin_orders' }],
                    [{ text: '⏳ Ожидают', callback_data: 'admin_waiting' }],
                    [{ text: '✅ Выполненные', callback_data: 'admin_completed' }],
                    [{ text: '📝 Логи', callback_data: 'admin_logs' }],
                    [{ text: '⭐️ Отзывы', callback_data: 'admin_reviews' }]
                ]
            }
        });
        return;
    }
    
    // ===== ВВОД ДАННЫХ ДЛЯ ПОКУПКИ =====
    if (state === 'waiting_admin_nick') {
        const level = userStates.get(`${userId}_level`);
        const price = ADMIN_PRICES[level];
        userStates.set(userId, 'waiting_admin_photo');
        userStates.set(`${userId}_nick`, text);
        userStates.set(`${userId}_level`, level);
        userStates.set(`${userId}_price`, price);
        await bot.sendMessage(userId, `🎮 Ник: ${text}\n\n💳 ${CARD_NUMBER}\n💰 ${price}₽\n\n📷 ОТПРАВЬТЕ СКРИНШОТ!`);
        return;
    }
    
    if (state === 'waiting_admin_photo' && photoId) {
        const nickname = userStates.get(`${userId}_nick`);
        const level = userStates.get(`${userId}_level`);
        const price = userStates.get(`${userId}_price`);
        await createOrder(userId, userName, username, nickname, 'admin', `${level} уровень`, 1, price, photoId);
        userStates.delete(userId);
        return;
    }
    
    if (state === 'waiting_donate_amount') {
        const rub = parseInt(text);
        if (isNaN(rub) || rub < 10 || rub > 50000) {
            await bot.sendMessage(userId, '❌ 10-50000');
            return;
        }
        userStates.set(userId, 'waiting_donate_nick');
        userStates.set(`${userId}_amount`, rub);
        await bot.sendMessage(userId, '🎮 Введите ник:');
        return;
    }
    
    if (state === 'waiting_donate_nick') {
        const rub = userStates.get(`${userId}_amount`);
        userStates.set(userId, 'waiting_donate_photo');
        userStates.set(`${userId}_nick`, text);
        userStates.set(`${userId}_amount`, rub);
        await bot.sendMessage(userId, `🎮 Ник: ${text}\n\n💳 ${CARD_NUMBER}\n💰 ${rub}₽ (${rub*PROMO}❤️)\n\n📷 СКРИНШОТ!`);
        return;
    }
    
    if (state === 'waiting_donate_photo' && photoId) {
        const nickname = userStates.get(`${userId}_nick`);
        const rub = userStates.get(`${userId}_amount`);
        await createOrder(userId, userName, username, nickname, 'donate', `${rub}₽`, rub*PROMO, rub, photoId);
        userStates.delete(userId);
        return;
    }
    
    if (state === 'waiting_jbox_quantity') {
        const qty = parseInt(text);
        if (isNaN(qty) || qty < 1 || qty > 1000) {
            await bot.sendMessage(userId, '❌ 1-1000');
            return;
        }
        userStates.set(userId, 'waiting_jbox_nick');
        userStates.set(`${userId}_qty`, qty);
        await bot.sendMessage(userId, '🎮 Введите ник:');
        return;
    }
    
    if (state === 'waiting_jbox_nick') {
        const qty = userStates.get(`${userId}_qty`);
        const price = qty * 10;
        userStates.set(userId, 'waiting_jbox_photo');
        userStates.set(`${userId}_nick`, text);
        userStates.set(`${userId}_qty`, qty);
        userStates.set(`${userId}_price`, price);
        await bot.sendMessage(userId, `🎮 Ник: ${text}\n\n💳 ${CARD_NUMBER}\n💰 ${price}₽ (${qty} J-BOX)\n\n📷 СКРИНШОТ!`);
        return;
    }
    
    if (state === 'waiting_jbox_photo' && photoId) {
        const nickname = userStates.get(`${userId}_nick`);
        const qty = userStates.get(`${userId}_qty`);
        const price = userStates.get(`${userId}_price`);
        await createOrder(userId, userName, username, nickname, 'jbox', `${qty} J-BOX`, qty, price, photoId);
        userStates.delete(userId);
        return;
    }
    
    // ОТВЕТ АДМИНА КЛИЕНТУ
    if (state === 'waiting_reply_to_client') {
        const orderNumber = userStates.get(`${userId}_reply_order`);
        const targetUserId = userStates.get(`${userId}_reply_user_id`);
        const targetUserName = userStates.get(`${userId}_reply_user_name`);
        const targetUserUsername = userStates.get(`${userId}_reply_user_username`);
        
        if (targetUserId && text) {
            await bot.sendMessage(targetUserId, `💬 <b>Администратор ${userName}:</b>\n\n${text}`, { parse_mode: 'HTML' });
            await bot.sendMessage(userId, '✅ Отправлено!');
            await sendToLogs('ОТВЕТИЛ КЛИЕНТУ', userId, userName, username, targetUserId, targetUserName, targetUserUsername, orderNumber, text);
        }
        userStates.delete(userId);
        return;
    }
    
    // ОТЗЫВ
    if (state === 'waiting_review_text') {
        const orderNumber = userStates.get(`${userId}_review_order`);
        const rating = userStates.get(`${userId}_review_rating`);
        db.run(`INSERT INTO reviews (user_id, user_name, username, order_number, rating, comment) VALUES (?, ?, ?, ?, ?, ?)`,
            [userId, userName, username, orderNumber, rating, text]);
        await bot.sendMessage(userId, '⭐️ Спасибо!');
        await sendToLogs('ОСТАВИЛ ОТЗЫВ', 0, userName, username, userId, userName, username, orderNumber, `${rating}⭐: ${text}`);
        userStates.delete(userId);
        return;
    }
});

// ========== ОБРАБОТЧИК КНОПОК ==========
bot.on('callback_query', async (query) => {
    const userId = query.from.id;
    const userName = query.from.first_name;
    const username = query.from.username;
    const data = query.data;
    
    await bot.answerCallbackQuery(query.id);
    
    // ВЫБОР УРОВНЯ АДМИНКИ
    if (data.startsWith('admin_')) {
        const level = parseInt(data.split('_')[1]);
        userStates.set(userId, 'waiting_admin_nick');
        userStates.set(`${userId}_level`, level);
        await bot.editMessageText(`🎮 ${level} уровень (${ADMIN_PRICES[level]}₽)\n\n📝 Введите ник:`, {
            chat_id: query.message.chat.id,
            message_id: query.message.message_id
        });
        return;
    }
    
    // ВЫБОР СУММЫ ДОНАТА
    if (data === 'donate_custom') {
        userStates.set(userId, 'waiting_donate_amount');
        await bot.editMessageText('🔢 Введите сумму (10-50000):', {
            chat_id: query.message.chat.id,
            message_id: query.message.message_id
        });
        return;
    }
    if (data.startsWith('donate_')) {
        const rub = parseInt(data.split('_')[1]);
        userStates.set(userId, 'waiting_donate_nick');
        userStates.set(`${userId}_amount`, rub);
        await bot.editMessageText(`🎁 ${rub}₽ (${rub*PROMO}❤️)\n\n📝 Введите ник:`, {
            chat_id: query.message.chat.id,
            message_id: query.message.message_id
        });
        return;
    }
    
    // ВЫБОР КОЛИЧЕСТВА J-BOX
    if (data === 'jbox_custom') {
        userStates.set(userId, 'waiting_jbox_quantity');
        await bot.editMessageText('🔢 Введите количество (1-1000):', {
            chat_id: query.message.chat.id,
            message_id: query.message.message_id
        });
        return;
    }
    if (data.startsWith('jbox_')) {
        const qty = parseInt(data.split('_')[1]);
        userStates.set(userId, 'waiting_jbox_nick');
        userStates.set(`${userId}_qty`, qty);
        await bot.editMessageText(`📦 ${qty} шт (${qty*10}₽)\n\n📝 Введите ник:`, {
            chat_id: query.message.chat.id,
            message_id: query.message.message_id
        });
        return;
    }
    
    // ===== ДЕЙСТВИЯ АДМИНА =====
    // ОТВЕТИТЬ КЛИЕНТУ
    if (data.startsWith('reply_')) {
        const orderNumber = parseInt(data.split('_')[1]);
        db.get(`SELECT user_id, user_name, username FROM orders WHERE order_number = ?`, [orderNumber], (err, order) => {
            if (order) {
                userStates.set(userId, 'waiting_reply_to_client');
                userStates.set(`${userId}_reply_order`, orderNumber);
                userStates.set(`${userId}_reply_user_id`, order.user_id);
                userStates.set(`${userId}_reply_user_name`, order.user_name);
                userStates.set(`${userId}_reply_user_username`, order.username);
                bot.sendMessage(userId, `💬 Напишите сообщение для клиента (Заказ #${orderNumber}):`);
            }
        });
        return;
    }
    
    // ПРИНЯТЬ В РАБОТУ
    if (data.startsWith('accept_')) {
        const orderNumber = parseInt(data.split('_')[1]);
        await db.run(`UPDATE orders SET status='processing' WHERE order_number=?`, [orderNumber]);
        await updateOrderButtons(orderNumber, 'processing');
        await sendToLogs('ПРИНЯЛ ЗАКАЗ', userId, userName, username, 0, null, null, orderNumber, 'Взял в работу');
        await bot.answerCallbackQuery(query.id, { text: '✅ Заказ принят!' });
        return;
    }
    
    // ВЫДАТЬ ТОВАР
    if (data.startsWith('complete_')) {
        const orderNumber = parseInt(data.split('_')[1]);
        db.get(`SELECT user_id, user_name, username, item, nickname FROM orders WHERE order_number=?`, [orderNumber], async (err, order) => {
            if (order) {
                await db.run(`UPDATE orders SET status='completed', completed_at=CURRENT_TIMESTAMP WHERE order_number=?`, [orderNumber]);
                await updateOrderButtons(orderNumber, 'completed');
                await bot.sendMessage(order.user_id,
                    `✅ <b>ЗАКАЗ #${orderNumber} ВЫПОЛНЕН!</b>\n\n📦 ${order.item}\n🎮 ${order.nickname}\n\n🙏 ОЦЕНИТЕ:`,
                    { parse_mode: 'HTML', reply_markup: {
                        inline_keyboard: [
                            [{ text: '⭐️ 1', callback_data: `rate_1_${orderNumber}` }, { text: '⭐️⭐️ 2', callback_data: `rate_2_${orderNumber}` }, { text: '⭐️⭐️⭐️ 3', callback_data: `rate_3_${orderNumber}` }],
                            [{ text: '⭐️⭐️⭐️⭐️ 4', callback_data: `rate_4_${orderNumber}` }, { text: '⭐️⭐️⭐️⭐️⭐️ 5', callback_data: `rate_5_${orderNumber}` }]
                        ]
                    }}
                );
                await sendToLogs('ВЫДАЛ ТОВАР', userId, userName, username, order.user_id, order.user_name, order.username, orderNumber, order.item);
                await bot.answerCallbackQuery(query.id, { text: '✅ Выдано!' });
            }
        });
        return;
    }
    
    // ОТМЕНИТЬ ЗАКАЗ
    if (data.startsWith('cancel_')) {
        const orderNumber = parseInt(data.split('_')[1]);
        db.get(`SELECT user_id, user_name, username FROM orders WHERE order_number=?`, [orderNumber], async (err, order) => {
            if (order) {
                await db.run(`UPDATE orders SET status='cancelled' WHERE order_number=?`, [orderNumber]);
                await updateOrderButtons(orderNumber, 'cancelled');
                await sendToLogs('ОТМЕНИЛ ЗАКАЗ', userId, userName, username, order.user_id, order.user_name, order.username, orderNumber, 'Отменён');
                await bot.answerCallbackQuery(query.id, { text: '❌ Отменён' });
            }
        });
        return;
    }
    
    // ОЦЕНКА
    if (data.startsWith('rate_')) {
        const parts = data.split('_');
        const rating = parseInt(parts[1]);
        const orderNumber = parseInt(parts[2]);
        db.get(`SELECT user_id, user_name, username FROM orders WHERE order_number=?`, [orderNumber], async (err, order) => {
            if (order) {
                userStates.set(userId, 'waiting_review_text');
                userStates.set(`${userId}_review_order`, orderNumber);
                userStates.set(`${userId}_review_rating`, rating);
                await bot.sendMessage(userId, `⭐️ ${rating}/5!\n\n📝 Напишите отзыв:`);
                await sendToLogs('ОЦЕНИЛ ЗАКАЗ', 0, userName, username, order.user_id, order.user_name, order.username, orderNumber, `${rating}⭐`);
            }
        });
        return;
    }
    
    // ===== АДМИН ПАНЕЛЬ =====
    if (data === 'admin_stats' && isAdmin(userId, username)) {
        db.get(`SELECT 
                COUNT(CASE WHEN status='waiting' THEN 1 END) as waiting,
                COUNT(CASE WHEN status='processing' THEN 1 END) as processing,
                COUNT(CASE WHEN status='completed' THEN 1 END) as completed,
                SUM(CASE WHEN status='completed' THEN price ELSE 0 END) as revenue
                FROM orders`, [], (err, row) => {
            bot.sendMessage(userId,
                `📊 <b>СТАТИСТИКА</b>\n\n⏳ Ожидают: ${row?.waiting || 0}\n🔄 В работе: ${row?.processing || 0}\n✅ Выполнено: ${row?.completed || 0}\n💰 Выручка: ${row?.revenue || 0}₽`,
                { parse_mode: 'HTML' }
            );
        });
        return;
    }
    
    if (data === 'admin_orders' && isAdmin(userId, username)) {
        db.all(`SELECT * FROM orders ORDER BY created_at DESC LIMIT 30`, [], (err, orders) => {
            if (!orders || orders.length === 0) {
                bot.sendMessage(userId, '📭 Заказов нет');
                return;
            }
            let msg = '📋 <b>ВСЕ ЗАКАЗЫ</b>\n\n';
            for (const o of orders) {
                const emoji = o.status === 'waiting' ? '⏳' : o.status === 'processing' ? '🔄' : o.status === 'completed' ? '✅' : '❌';
                msg += `${emoji} <b>#${o.order_number}</b> - ${o.price}₽\n   👤 ${o.user_name} | 🎮 ${o.nickname}\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
            }
            bot.sendMessage(userId, msg, { parse_mode: 'HTML' });
        });
        return;
    }
    
    if (data === 'admin_waiting' && isAdmin(userId, username)) {
        db.all(`SELECT * FROM orders WHERE status='waiting'`, [], (err, orders) => {
            if (!orders || orders.length === 0) {
                bot.sendMessage(userId, '⏳ Нет заказов');
                return;
            }
            let msg = '⏳ <b>ЗАКАЗЫ НА ВЫДАЧУ</b>\n\n';
            for (const o of orders) {
                msg += `<b>#${o.order_number}</b> - ${o.price}₽\n   👤 ${o.user_name} | 🎮 ${o.nickname}\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
            }
            bot.sendMessage(userId, msg, { parse_mode: 'HTML' });
        });
        return;
    }
    
    if (data === 'admin_completed' && isAdmin(userId, username)) {
        db.all(`SELECT * FROM orders WHERE status='completed' ORDER BY created_at DESC LIMIT 30`, [], (err, orders) => {
            if (!orders || orders.length === 0) {
                bot.sendMessage(userId, '✅ Нет заказов');
                return;
            }
            let msg = '✅ <b>ВЫПОЛНЕННЫЕ ЗАКАЗЫ</b>\n\n';
            for (const o of orders) {
                msg += `<b>#${o.order_number}</b> - ${o.price}₽\n   👤 ${o.user_name} | 🎮 ${o.nickname}\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
            }
            bot.sendMessage(userId, msg, { parse_mode: 'HTML' });
        });
        return;
    }
    
    if (data === 'admin_logs' && isAdmin(userId, username)) {
        db.all(`SELECT * FROM logs ORDER BY timestamp DESC LIMIT 20`, [], (err, logs) => {
            if (!logs || logs.length === 0) {
                bot.sendMessage(userId, '📝 Логов нет');
                return;
            }
            let msg = '📝 <b>ПОСЛЕДНИЕ ЛОГИ</b>\n\n';
            for (const log of logs) {
                msg += `🕐 ${log.timestamp}\n🎬 ${log.action}\n👤 ${log.admin_name}\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
            }
            bot.sendMessage(userId, msg, { parse_mode: 'HTML' });
        });
        return;
    }
    
    if (data === 'admin_reviews' && isAdmin(userId, username)) {
        db.all(`SELECT * FROM reviews ORDER BY created_at DESC LIMIT 20`, [], (err, reviews) => {
            if (!reviews || reviews.length === 0) {
                bot.sendMessage(userId, '📭 Отзывов нет');
                return;
            }
            let msg = '⭐️ <b>ОТЗЫВЫ</b>\n\n';
            for (const rev of reviews) {
                msg += `👤 ${rev.user_name}\n`;
                if (rev.rating) msg += `⭐️ ${'⭐️'.repeat(rev.rating)}\n`;
                msg += `💬 "${rev.comment}"\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
            }
            bot.sendMessage(userId, msg, { parse_mode: 'HTML' });
        });
        return;
    }
});

console.log('✅ Бот готов!');
console.log(`💳 Карта: ${CARD_NUMBER}`);