import 'dotenv/config';
import { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, EmbedBuilder } from 'discord.js';
import PearAPI from './pear-api.js';

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const pear = new PearAPI(
    process.env.PEAR_API_URL, 
    process.env.CLIENT_ID, 
    process.env.PRIVATE_KEY
);

// --- Slash Commands Definitions ---
const commands = [
    new SlashCommandBuilder().setName('wallet').setDescription('Show deposit address'),
    new SlashCommandBuilder().setName('approve').setDescription('Run One-Time Agent Setup'),
    new SlashCommandBuilder().setName('trade').setDescription('Open a new trade (Custom Input)'),
    new SlashCommandBuilder().setName('positions').setDescription('View and Manage Positions'),
    new SlashCommandBuilder().setName('check').setDescription('Check Agent Status')
].map(command => command.toJSON());

// --- Register Commands ---
const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);

(async () => {
    try {
        console.log('Started refreshing application (/) commands.');
        await rest.put(Routes.applicationCommands(process.env.DISCORD_CLIENT_ID), { body: commands });
        console.log('Successfully reloaded application (/) commands.');
    } catch (error) {
        console.error(error);
    }
})();

// --- Event Handlers ---

client.on('interactionCreate', async interaction => {
    if (!interaction.isChatInputCommand() && !interaction.isButton() && !interaction.isModalSubmit()) return;

    // --- COMMANDS ---
    if (interaction.isChatInputCommand()) {
        const { commandName } = interaction;

        if (commandName === 'wallet') {
            const address = pear.getAddress();
            await interaction.reply({ content: `💰 **Main Wallet:** \`${address}\`\n\n_Send USDC (Arbitrum) here._`, ephemeral: true });
        }

        if (commandName === 'approve') {
            await interaction.deferReply({ ephemeral: true });
            try {
                const agentAddr = await pear.setupAgentAndApprovals();
                await interaction.editReply(`✅ **Setup Complete!**\nAgent: \`${agentAddr}\``);
            } catch (error) {
                await interaction.editReply(`❌ Setup Failed: ${error.message}`);
            }
        }

        if (commandName === 'check') {
            await interaction.deferReply({ ephemeral: true });
            try {
                const wallet = await pear.getAgentWallet();
                await interaction.editReply(`✅ **Agent Active:** \`${wallet.address}\``);
            } catch (error) {
                await interaction.editReply(`❌ Check Failed: ${error.message}`);
            }
        }

        if (commandName === 'trade') {
            // Show Modal for Input
            const modal = new ModalBuilder()
                .setCustomId('trade_modal')
                .setTitle('Open Pair Trade');

            const pairInput = new TextInputBuilder()
                .setCustomId('pair')
                .setLabel("Pair (e.g. ETH/BTC)")
                .setStyle(TextInputStyle.Short)
                .setPlaceholder("ETH/BTC")
                .setRequired(true);

            const amountInput = new TextInputBuilder()
                .setCustomId('amount')
                .setLabel("Amount (USD)")
                .setStyle(TextInputStyle.Short)
                .setPlaceholder("25")
                .setRequired(true);

            const leverageInput = new TextInputBuilder()
                .setCustomId('leverage')
                .setLabel("Leverage (1-100)")
                .setStyle(TextInputStyle.Short)
                .setPlaceholder("3")
                .setRequired(true);

            modal.addComponents(
                new ActionRowBuilder().addComponents(pairInput),
                new ActionRowBuilder().addComponents(amountInput),
                new ActionRowBuilder().addComponents(leverageInput)
            );

            await interaction.showModal(modal);
        }

        if (commandName === 'positions') {
            await interaction.deferReply({ ephemeral: true });
            try {
                const positions = await pear.getPositions();
                if (!positions.length) return interaction.editReply('No open positions.');

                const embeds = [];
                const rows = [];

                for (const p of positions) {
                    // FIX: Safe navigation to prevent crash if assets are missing
                    const longCoin = p.longAssets?.[0]?.coin || 'UNK';
                    const shortCoin = p.shortAssets?.[0]?.coin || 'UNK';
                    const pair = `${longCoin}/${shortCoin}`;
                    
                    const pnl = parseFloat(p.unrealizedPnl || 0).toFixed(2);
                    const color = pnl >= 0 ? 0x00FF00 : 0xFF0000;

                    const longLeverage = p.longAssets?.[0]?.leverage;
                    const shortLeverage = p.shortAssets?.[0]?.leverage;
                    
                    // Cleaner leverage display logic
                    let levDisplay = 'N/A';
                    if (longLeverage) levDisplay = `${longLeverage}x`;
                    else if (shortLeverage) levDisplay = `${shortLeverage}x`;

                    const embed = new EmbedBuilder()
                        .setColor(color)
                        .setTitle(`📊 ${pair}`)
                        .addFields(
                            { name: 'Value', value: `$${parseFloat(p.positionValue).toFixed(2)}`, inline: true },
                            { name: 'PnL', value: `$${pnl}`, inline: true },
                            { name: 'Leverage', value: levDisplay, inline: true }
                        );
                    
                    embeds.push(embed);

                    const closeBtn = new ButtonBuilder()
                        .setCustomId(`close_${p.positionId}`)
                        .setLabel(`Close ${pair}`)
                        .setStyle(ButtonStyle.Danger);
                    
                    rows.push(new ActionRowBuilder().addComponents(closeBtn));
                }

                await interaction.editReply({ embeds: embeds, components: rows });

            } catch (error) {
                await interaction.editReply(`❌ Failed: ${error.message}`);
            }
        }
    }

    // --- MODAL SUBMIT (Trade Execution) ---
    if (interaction.isModalSubmit()) {
        if (interaction.customId === 'trade_modal') {
            await interaction.deferReply();
            
            const pairStr = interaction.fields.getTextInputValue('pair').toUpperCase();
            const amountStr = interaction.fields.getTextInputValue('amount');
            const levStr = interaction.fields.getTextInputValue('leverage');

            if (!pairStr.includes('/')) return interaction.editReply("❌ Invalid Pair format. Use LONG/SHORT (e.g. ETH/BTC)");

            const [long, short] = pairStr.split('/');
            const amount = parseFloat(amountStr);
            const leverage = parseInt(levStr);

            try {
                const result = await pear.executePairTrade(long.trim(), short.trim(), amount, leverage);
                
                const embed = new EmbedBuilder()
                    .setColor(0x0099FF)
                    .setTitle(`✅ Trade Executed!`)
                    .setDescription(`ID: \`${result.orderId}\``)
                    .addFields(
                        { name: 'Pair', value: `${long}/${short}`, inline: true },
                        { name: 'Size', value: `$${amount}`, inline: true },
                        { name: 'Lev', value: `${leverage}x`, inline: true }
                    );

                await interaction.editReply({ embeds: [embed] });
            } catch (error) {
                await interaction.editReply(`❌ Trade Failed: ${error.message}`);
            }
        }
    }

    // --- BUTTONS (Close Position) ---
    if (interaction.isButton()) {
        if (interaction.customId.startsWith('close_')) {
            const positionId = interaction.customId.split('_')[1];
            await interaction.deferReply({ ephemeral: true });
            
            try {
                await pear.closePosition(positionId);
                await interaction.editReply(`✅ **Position Closed Successfully!**`);
            } catch (error) {
                await interaction.editReply(`❌ Close Failed: ${error.message}`);
            }
        }
    }
});

client.login(process.env.DISCORD_TOKEN);
console.log('🍐 Pear Buddy (Discord Twin) is running...');
