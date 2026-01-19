import { createWalletClient, custom } from 'viem';
import { arbitrum } from 'viem/chains';
import { ExchangeClient, HttpTransport } from '@nktkas/hyperliquid';
import axios from 'axios';

const connectBtn = document.getElementById('connectBtn');
const approveBtn = document.getElementById('approveBtn');
const statusEl = document.getElementById('status');
const agentEl = document.getElementById('agentAddr');
const step1 = document.getElementById('step1');
const step2 = document.getElementById('step2');

// Get userId from URL (passed by bot)
const urlParams = new URLSearchParams(window.location.search);
const telegramUserId = urlParams.get('userId');

const PEAR_API_URL = 'https://hl-v2.pearprotocol.io';
const CLIENT_ID = 'HLHackathon1';
const BUILDER_ADDRESS = "0xA47D4d99191db54A4829cdf3de2417E527c3b042";
const BOT_SERVER_URL = "http://localhost:3000";

let walletClient;
let accountAddress;
let accessToken;
let refreshToken;
let pearAgentAddress;

if (!telegramUserId) {
    statusEl.innerText = "❌ Missing userId. Open link from Telegram.";
    connectBtn.disabled = true;
}

connectBtn.onclick = async () => {
    if (!window.ethereum) return alert("Please install Metamask!");
    
    try {
        const tempClient = createWalletClient({ transport: custom(window.ethereum) });
        const [addr] = await tempClient.requestAddresses();
        accountAddress = addr;

        walletClient = createWalletClient({
            account: accountAddress,
            chain: arbitrum,
            transport: custom(window.ethereum)
        });
        
        statusEl.innerText = `✅ Connected: ${accountAddress.slice(0,6)}... Logging in...`;

        // 1. Login to Pear (Get Tokens)
        const msgRes = await axios.get(`${PEAR_API_URL}/auth/eip712-message`, {
            params: { address: accountAddress, clientId: CLIENT_ID }
        });
        const eipData = msgRes.data;
        const signature = await walletClient.signTypedData({
            domain: eipData.domain,
            types: eipData.types,
            primaryType: Object.keys(eipData.types).find(k => k !== 'EIP712Domain'),
            message: eipData.message
        });
        const authRes = await axios.post(`${PEAR_API_URL}/auth/login`, {
            method: 'eip712',
            address: accountAddress,
            clientId: CLIENT_ID,
            details: { signature, timestamp: eipData.message.timestamp }
        });
        accessToken = authRes.data.accessToken;
        refreshToken = authRes.data.refreshToken;

        // 2. Get Pear Agent
        try {
            const agentRes = await axios.get(`${PEAR_API_URL}/agentWallet`, {
                headers: { 'Authorization': `Bearer ${accessToken}` }
            });
            pearAgentAddress = agentRes.data.agentWalletAddress;
        } catch (e) {
            // Create if missing
            const createRes = await axios.post(`${PEAR_API_URL}/agentWallet`, {}, {
                headers: { 'Authorization': `Bearer ${accessToken}` }
            });
            pearAgentAddress = createRes.data.agentWalletAddress;
        }

        agentEl.innerText = `${pearAgentAddress.slice(0,6)}...${pearAgentAddress.slice(-4)}`;
        step1.classList.add('hidden');
        step2.classList.remove('hidden');

    } catch (e) {
        console.error(e);
        statusEl.innerText = `❌ Error: ${e.message}`;
    }
};

approveBtn.onclick = async () => {
    try {
        statusEl.innerText = "⏳ 1/2: Approving Agent...";
        approveBtn.disabled = true;

        const client = new ExchangeClient({
            wallet: walletClient,
            transport: new HttpTransport(),
            isTestnet: false
        });

        await client.approveAgent({
            agentAddress: pearAgentAddress,
            agentName: "PearBuddy"
        });

        statusEl.innerText = "⏳ 2/2: Approving Fees...";
        await client.approveBuilderFee({
            builder: BUILDER_ADDRESS,
            maxFeeRate: "0.1%"
        });

        // 3. HANDOFF TO BOT
        statusEl.innerText = "⏳ Linking to Bot...";
        await axios.post(`${BOT_SERVER_URL}/pear/complete-setup`, {
            userId: telegramUserId,
            address: accountAddress,
            accessToken,
            refreshToken,
            pearAgentAddress
        });

        statusEl.innerText = "🎉 Success! Check Telegram.";
        approveBtn.style.display = 'none';

    } catch (e) {
        console.error(e);
        statusEl.innerText = `❌ Failed: ${e.message}`;
        approveBtn.disabled = false;
    }
};
