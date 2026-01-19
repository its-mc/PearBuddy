import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { Telegraf, Markup } from 'telegraf';
import { db } from './storage.js';
import axios from 'axios';

const bot = new Telegraf(process.env.BOT_TOKEN);
const app = express();
app.use(cors());
app.use(express.json());

const PEAR_API_URL = process.env.PEAR_API_URL || 'https://hl-v2.pearprotocol.io';
const CLIENT_ID = process.env.CLIENT_ID || 'HLHackathon1';
const WEB_URL = 'http://localhost:5173'; 
const PORT = 3000;

// ============ BRIDGE ROUTES ============

// 1. Frontend calls this to send tokens to the bot
app.post('/pear/complete-setup', async (req, res) => {
    const { userId, address, accessToken, refreshToken, pearAgentAddress } = req.body;
    
    console.log(`[Setup] Linking User ${userId} -> Wallet ${address}`);

    // Store the MAIN WALLET session
    db.set(userId, {
        accessToken,
        refreshToken,
        walletAddress: address,
        pearAgentAddress,
        connectedAt: Date.now()
    });

    // Notify User in Telegram
    bot.telegram.sendMessage(userId, 
        `✅ *Wallet Connected!* \n\n` +
        `Main Wallet: \`${address.slice(0,6)}...${address.slice(-4)}\`\n` +
        `Pear Agent: \`${pearAgentAddress.slice(0,6)}...${pearAgentAddress.slice(-4)}\`\n\n` +
        `You can now trade with your Main Wallet funds!`,
        { 
            parse_mode: 'Markdown',
            ...Markup.inlineKeyboard([
                [Markup.button.callback('⚡ Quick ETH/BTC ($12)', 'exec_trade_12')],
                [Markup.button.callback('📊 Check Positions', 'btn_positions')]
            ])
        }
    ).catch(e => console.error('Notify failed:', e));

    res.json({ success: true });
});

// ============ TELEGRAM BOT ============

bot.start((ctx) => {
    const userId = ctx.from.id;
    // Pass the userId to the frontend so it knows who to link
    const connectLink = `${WEB_URL}?userId=${userId}`;
    
    ctx.reply(
        '🍐 *Pear Buddy - Setup*\n\n' +
        '1. Click the link below.\n' +
        '2. Connect Wallet & Approve.\n' +
        '3. Return here to trade.',
        {
            parse_mode: 'Markdown',
            ...Markup.inlineKeyboard([
                [Markup.button.url('🔗 Connect Wallet (Web)', connectLink)]
            ])
        }
    );
});

// Helper for authenticated calls using stored tokens
async function pearRequest(userId, method, endpoint, data = null) {
    const userData = db.get(userId);
    if (!userData?.accessToken) throw new Error("Wallet not connected.");

    try {
        const config = {
            method,
            url: `${PEAR_API_URL}${endpoint}`,
            headers: { 'Authorization': `Bearer ${userData.accessToken}` },
            data
        };
        const response = await axios(config);
        return response.data;
    } catch (error) {
        // TODO: Handle refresh token here if needed
        throw error;
    }
}

// Trade Handler
bot.action('exec_trade_12', async (ctx) => {
    const userId = ctx.from.id;
    ctx.reply("🍐 Executing $12 Trade...");

    try {
        const payload = {
            slippage: 0.05,
            executionType: "MARKET",
            leverage: 3,
            usdValue: 12, // FIXED: Fits in your $14.98 balance
            longAssets: [{ asset: "ETH", weight: 1.0 }],
            shortAssets: [{ asset: "BTC", weight: 1.0 }]
        };

        const result = await pearRequest(userId, 'POST', '/positions', payload);
        ctx.reply(`✅ *Success!* Order ID: \`${result.orderId}\``, { parse_mode: 'Markdown' });
    } catch (e) {
        console.error(e);
        const msg = e.response?.data?.message || e.message;
        ctx.reply(`❌ Failed: ${msg}`);
    }
});

bot.action('btn_positions', async (ctx) => {
    const userId = ctx.from.id;
    ctx.reply("🔄 Fetching...");
    try {
        const positions = await pearRequest(userId, 'GET', '/positions');
        if (!positions.length) return ctx.reply("No open positions.");
        
        for (const p of positions) {
            ctx.reply(`📊 Position: ${p.positionValue} USD | PnL: ${p.unrealizedPnl}`);
        }
    } catch (e) {
        ctx.reply(`❌ Error: ${e.message}`);
    }
});

// Start Server & Bot
app.listen(PORT, () => console.log(`API running on port ${PORT}`));
bot.launch();
console.log('Bot running...');
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
