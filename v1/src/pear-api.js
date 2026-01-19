import axios from 'axios';
import { signLoginMessage } from './signer.js';
import { ethers } from 'ethers';
import { ExchangeClient, HttpTransport } from '@nktkas/hyperliquid';
import { privateKeyToAccount } from 'viem/accounts';

class PearAPI {
    constructor(baseUrl, clientId, privateKey) {
        this.baseUrl = baseUrl;
        this.clientId = clientId;
        this.wallet = new ethers.Wallet(privateKey);
        this.privateKey = privateKey;
        this.accessToken = null;
        this.refreshToken = null;
    }

    getAddress() {
        return this.wallet.address;
    }

    async login() {
        try {
            console.log("Initiating Pear login...");
            const address = this.wallet.address;

            const msgResponse = await axios.get(`${this.baseUrl}/auth/eip712-message`, {
                params: { address: address, clientId: this.clientId }
            });
            
            const eipData = msgResponse.data;
            const domain = eipData.domain;
            const types = { ...eipData.types };
            const value = eipData.message;

            if (types.EIP712Domain) {
                delete types.EIP712Domain;
            }

            const signature = await this.wallet.signTypedData(domain, types, value);

            const authResponse = await axios.post(`${this.baseUrl}/auth/login`, {
                method: 'eip712',
                address: address,
                clientId: this.clientId,
                details: { signature, timestamp: value.timestamp }
            });

            this.accessToken = authResponse.data.accessToken;
            this.refreshToken = authResponse.data.refreshToken;
            
            console.log("Pear Login successful!");
            return true;

        } catch (error) {
            console.error("Login failed:", error.response ? error.response.data : error.message);
            throw error;
        }
    }

    async getAgentWallet() {
        if (!this.accessToken) await this.login();
        try {
            const response = await axios.get(`${this.baseUrl}/agentWallet`, {
                headers: { 'Authorization': `Bearer ${this.accessToken}` }
            });
            const addr = response.data.agentWalletAddress || response.data.address || "HIDDEN";
            return { status: "ACTIVE", address: addr };
        } catch (error) {
            if (error.response && error.response.status === 404) {
                return { status: "NOT_FOUND" };
            }
            throw error;
        }
    }

    async setupAgentAndApprovals() {
        if (!this.accessToken) await this.login();

        console.log("1. Creating Agent Wallet on Pear...");
        let agentAddress;
        try {
            const getRes = await axios.get(`${this.baseUrl}/agentWallet`, {
                headers: { 'Authorization': `Bearer ${this.accessToken}` }
            });
            agentAddress = getRes.data.agentWalletAddress;
            console.log(`Found existing agent: ${agentAddress}`);
        } catch (e) {
            const createRes = await axios.post(`${this.baseUrl}/agentWallet`, {}, {
                headers: { 'Authorization': `Bearer ${this.accessToken}` }
            });
            agentAddress = createRes.data.agentWalletAddress;
            console.log(`Created new agent: ${agentAddress}`);
        }

        console.log("2. Approving Agent on Hyperliquid (L1)...");
        const formattedKey = this.privateKey.startsWith('0x') ? this.privateKey : `0x${this.privateKey}`;
        const account = privateKeyToAccount(formattedKey);
        
        const client = new ExchangeClient({
            wallet: account,
            transport: new HttpTransport(), 
        });

        console.log(`Approving agent ${agentAddress} for main wallet ${account.address}...`);
        try {
            const approveResult = await client.approveAgent({
                agentAddress: agentAddress,
                agentName: "PearBot"
            });
            console.log("Agent Approval Result:", approveResult);
        } catch (err) {
            console.error("Agent Approval Failed (might be already approved):", err.message);
        }

        console.log("3. Approving Builder Fee...");
        const builderAddress = "0xA47D4d99191db54A4829cdf3de2417E527c3b042"; 
        try {
            const feeResult = await client.approveBuilderFee({
                builder: builderAddress,
                maxFeeRate: "0.1%", 
            });
            console.log("Builder Fee Approval Result:", feeResult);
        } catch (err) {
             console.error("Builder Fee Approval Failed:", err.message);
        }

        return agentAddress;
    }

    async executePairTrade(longAsset, shortAsset, amountUsd, leverage, tpPercent = null, slPercent = null) {
        if (!this.accessToken) await this.login();

        const payload = {
            slippage: 0.05,
            executionType: "MARKET",
            leverage: parseInt(leverage),
            usdValue: parseFloat(amountUsd),
            longAssets: [ { asset: longAsset.toUpperCase(), weight: 1.0 } ],
            shortAssets: [ { asset: shortAsset.toUpperCase(), weight: 1.0 } ]
        };

        // Add TP/SL if provided
        if (tpPercent) {
            payload.takeProfit = { type: "PERCENTAGE", value: parseFloat(tpPercent) };
        }
        if (slPercent) {
            payload.stopLoss = { type: "PERCENTAGE", value: parseFloat(slPercent) };
        }

        try {
            console.log("SENDING PAYLOAD:", JSON.stringify(payload));
            const response = await axios.post(`${this.baseUrl}/positions`, payload, {
                headers: { 'Authorization': `Bearer ${this.accessToken}` }
            });
            console.log("Trade executed successfully:", response.data);
            return response.data;
        } catch (error) {
            console.error("Trade failed:", error.response ? error.response.data : error.message);
            if (error.response && error.response.status === 401) {
                await this.login();
                return this.executePairTrade(longAsset, shortAsset, amountUsd, leverage, tpPercent, slPercent);
            }
            if (error.response && error.response.status === 500) {
                 throw new Error(`Server Error (500). Payload: ${JSON.stringify(payload)}`);
            }
            throw error;
        }
    }

    async closePosition(positionId) {
        if (!this.accessToken) await this.login();
        
        const payload = {
            executionType: "MARKET"
            // slippage removed as it caused 400 Bad Request
        };

        try {
            console.log(`Closing position ${positionId}...`);
            const response = await axios.post(`${this.baseUrl}/positions/${positionId}/close`, payload, {
                headers: { 'Authorization': `Bearer ${this.accessToken}` }
            });
            console.log("Close executed:", response.data);
            return response.data;
        } catch (error) {
            console.error("Close failed:", error.response ? error.response.data : error.message);
            if (error.response && error.response.status === 401) {
                await this.login();
                return this.closePosition(positionId);
            }
            throw error;
        }
    }

    async getPositions() {
        if (!this.accessToken) await this.login();
        try {
            const response = await axios.get(`${this.baseUrl}/positions`, {
                headers: { 'Authorization': `Bearer ${this.accessToken}` }
            });
            return response.data;
        } catch (error) {
            console.error("Get positions failed:", error.response ? error.response.data : error.message);
            if (error.response && error.response.status === 401) {
                await this.login();
                return this.getPositions();
            }
            return [];
        }
    }
}

export default PearAPI;
