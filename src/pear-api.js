import axios from 'axios';
import { signLoginMessage } from './signer.js';
import { ethers } from 'ethers';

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

            if (types.EIP712Domain) delete types.EIP712Domain;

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

    // New helper to ensure Pear Agent exists and get address
    async ensureAgent() {
        if (!this.accessToken) await this.login();
        try {
            // Try get
            const response = await axios.get(`${this.baseUrl}/agentWallet`, {
                headers: { 'Authorization': `Bearer ${this.accessToken}` }
            });
            return response.data.agentWalletAddress;
        } catch (error) {
            if (error.response && error.response.status === 404) {
                // Try create
                console.log("Creating new Pear Agent...");
                const createRes = await axios.post(`${this.baseUrl}/agentWallet`, {}, {
                    headers: { 'Authorization': `Bearer ${this.accessToken}` }
                });
                return createRes.data.agentWalletAddress;
            }
            throw error;
        }
    }

    async executePairTrade(longAsset, shortAsset, amountUsd, leverage) {
        if (!this.accessToken) await this.login();

        const payload = {
            slippage: 0.05,
            executionType: "MARKET",
            leverage: parseInt(leverage),
            usdValue: parseFloat(amountUsd),
            longAssets: [ { asset: longAsset.toUpperCase(), weight: 1.0 } ],
            shortAssets: [ { asset: shortAsset.toUpperCase(), weight: 1.0 } ]
        };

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
                return this.executePairTrade(longAsset, shortAsset, amountUsd, leverage);
            }
            if (error.response && error.response.status === 500) {
                 throw new Error(`Server Error (500). Payload: ${JSON.stringify(payload)}`);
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
            if (error.response && error.response.status === 401) {
                await this.login();
                return this.getPositions();
            }
            return [];
        }
    }
    
    async closePosition(positionId) {
        if (!this.accessToken) await this.login();
        try {
            const response = await axios.post(`${this.baseUrl}/positions/${positionId}/close`, 
                { executionType: "MARKET" },
                { headers: { 'Authorization': `Bearer ${this.accessToken}` } }
            );
            return response.data;
        } catch (error) {
            if (error.response && error.response.status === 401) {
                await this.login();
                return this.closePosition(positionId);
            }
            throw error;
        }
    }
}

export default PearAPI;
