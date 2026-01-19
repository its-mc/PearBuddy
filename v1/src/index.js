import 'dotenv/config';
import { Telegraf, Markup } from 'telegraf';
import PearAPI from './pear-api.js';

const bot = new Telegraf(process.env.BOT_TOKEN);
const pear = new PearAPI(
    process.env.PEAR_API_URL, 
    process.env.CLIENT_ID, 
    process.env.PRIVATE_KEY
);

// Simple in-memory session store (Map<userId, state>)
const userStates = new Map();

const MAIN_MENU = Markup.inlineKeyboard([
    [Markup.button.callback('📈 New Trade', 'btn_trade_menu')],
    [Markup.button.callback('📊 My Positions', 'btn_positions')],
    [Markup.button.callback('💰 Wallet', 'btn_wallet'), Markup.button.callback('⚙️ Setup', 'btn_setup')]
]);

bot.start((ctx) => {
    userStates.delete(ctx.from.id); // Reset state
    ctx.reply(
        '🍐 *Welcome to Pear Buddy!* 🤖\n\n' +
        'Your interactive pair trading assistant.\n' +
        'Choose an option:',
        { 
            parse_mode: 'Markdown',
            ...MAIN_MENU
        }
    );
});

// --- Button Handlers ---

bot.action('btn_wallet', (ctx) => {
    const address = pear.getAddress();
    ctx.reply(`💰 *Main Wallet:* \`${address}\``, { parse_mode: 'Markdown' });
});

bot.action('btn_setup', async (ctx) => {
    ctx.answerCbQuery();
    ctx.reply('⚙️ Running Setup... (Approving Agent & Fees)');
    try {
        const agentAddr = await pear.setupAgentAndApprovals();
        ctx.reply(`✅ *Setup Complete!* Agent: \`${agentAddr}\``, { parse_mode: 'Markdown' });
    } catch (error) {
        ctx.reply(`❌ Setup Failed: ${error.message}`);
    }
});

bot.action('btn_positions', async (ctx) => {
    ctx.answerCbQuery();
    ctx.reply('🔄 Checking positions...');
    try {
        const positions = await pear.getPositions();
        if (!positions.length) return ctx.reply('No open positions.', MAIN_MENU);
        
        for (const p of positions) {
            const pnl = parseFloat(p.unrealizedPnl || 0).toFixed(2);
            const val = parseFloat(p.positionValue || 0).toFixed(2);
            const icon = pnl >= 0 ? '🟢' : '🔴';
            const long = p.longAssets?.[0]?.coin || 'UNK';
            const short = p.shortAssets?.[0]?.coin || 'UNK';
            
            await ctx.reply(
                `📊 *${long}/${short}*\nValue: $${val} | PnL: ${icon} $${pnl}`,
                {
                    parse_mode: 'Markdown',
                    ...Markup.inlineKeyboard([
                        Markup.button.callback(`❌ Close`, `close_${p.positionId}`)
                    ])
                }
            );
        }
    } catch (error) {
        ctx.reply(`❌ Failed: ${error.message}`);
    }
});

// --- Trade Flow ---

bot.action('btn_trade_menu', (ctx) => {
    ctx.answerCbQuery();
    ctx.reply(
        '📉 *Select Trade Type:*',
        Markup.inlineKeyboard([
            [Markup.button.callback('⚡ Quick ETH/BTC', 'exec_trade_15')],
            [Markup.button.callback('🛠️ Custom Pair', 'start_custom_trade')],
            [Markup.button.callback('🔙 Back', 'btn_back')]
        ])
    );
});

bot.action('btn_back', (ctx) => {
    ctx.answerCbQuery();
    ctx.reply('Main Menu:', MAIN_MENU);
});

// Preset Trade
bot.action('exec_trade_15', (ctx) => executeTrade(ctx, 'ETH', 'BTC', 15, 3));

// Custom Trade Wizard
bot.action('start_custom_trade', (ctx) => {
    ctx.answerCbQuery();
    userStates.set(ctx.from.id, { step: 'ASK_PAIR' });
    ctx.reply('💱 **Enter Pair (Long/Short):**\n(e.g. SOL/ETH or BTC/USDC)', { parse_mode: 'Markdown' });
});

// Handle User Inputs for Custom Trade
bot.on('text', async (ctx) => {
    const userId = ctx.from.id;
    const state = userStates.get(userId);

    if (!state) return; // Ignore if not in a flow

    // Step 1: Pair
    if (state.step === 'ASK_PAIR') {
        const text = ctx.message.text.toUpperCase();
        if (!text.includes('/')) return ctx.reply('⚠️ Format: LONG/SHORT (e.g. SOL/ETH)');
        
        const [long, short] = text.split('/');
        state.long = long.trim();
        state.short = short.trim();
        state.step = 'ASK_AMOUNT';
        userStates.set(userId, state);
        
        return ctx.reply(`💰 **Enter Amount (USD) for ${state.long}/${state.short}:**\n(e.g. 25)`);
    }

    // Step 2: Amount
    if (state.step === 'ASK_AMOUNT') {
        const amount = parseFloat(ctx.message.text);
        if (isNaN(amount) || amount < 10) {
            return ctx.reply('⚠️ Invalid amount. Minimum is $10. Please try again:');
        }
        state.amount = amount;
        state.step = 'ASK_LEVERAGE';
        userStates.set(userId, state);
        
        // --- DYNAMIC LEVERAGE GRID GENERATION ---
        const buttons = [];
        let row = [];

        // 1x to 10x (Increment 1) -> 5 buttons per row
        for (let i = 1; i <= 10; i++) {
            row.push(Markup.button.callback(`${i}x`, `lev_${i}`));
            if (row.length === 5) {
                buttons.push(row);
                row = [];
            }
        }
        if (row.length > 0) buttons.push(row); // Should not happen with 10 buttons

        // 15x to 100x (Increment 5) -> 5 buttons per row
        row = [];
        for (let i = 15; i <= 100; i += 5) {
            row.push(Markup.button.callback(`${i}x`, `lev_${i}`));
            if (row.length === 5) {
                buttons.push(row);
                row = [];
            }
        }
        if (row.length > 0) buttons.push(row); // Flush remaining

        return ctx.reply(
            '⚡ **Select Leverage:**',
            Markup.inlineKeyboard(buttons)
        );
    }
});

// Handle Leverage Selection (Final Step)
bot.action(/lev_(\d+)/, (ctx) => {
    const userId = ctx.from.id;
    const state = userStates.get(userId);
    
    if (!state || state.step !== 'ASK_LEVERAGE') return ctx.answerCbQuery("Session expired.");

    const leverage = parseInt(ctx.match[1]);
    userStates.delete(userId); // Clear state

    executeTrade(ctx, state.long, state.short, state.amount, leverage);
});

async function executeTrade(ctx, long, short, amount, leverage) {
    // Only answer if callback query exists
    if (ctx.callbackQuery) ctx.answerCbQuery();
    
    ctx.reply(`🍐 Opening ${long}/${short} ($${amount}, ${leverage}x)...`);
    try {
        const result = await pear.executePairTrade(long, short, amount, leverage);
        ctx.reply(`✅ *Trade Open!* ID: \`${result.orderId}\``, { parse_mode: 'Markdown' });
    } catch (error) {
        console.error(error);
        ctx.reply(`❌ Trade Failed: ${error.message}`);
    }
}

// Close Position
bot.action(/close_(.+)/, async (ctx) => {
    const positionId = ctx.match[1];
    ctx.answerCbQuery("Closing...");
    ctx.reply(`⏳ Closing...`);
    try {
        await pear.closePosition(positionId);
        ctx.reply(`✅ *Closed Successfully!*`, { parse_mode: 'Markdown' });
    } catch (error) {
        ctx.reply(`❌ Close Failed: ${error.message}`);
    }
});

bot.launch();
console.log('🍐 Pear Buddy V3.3 (Degen Grid) is running...');
console.log(`💰 Main Address: ${pear.getAddress()}`);

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
