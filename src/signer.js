import { ethers } from 'ethers';

/**
 * Signs the EIP-712 message required by Pear Protocol
 * @param {string} privateKey - The wallet private key
 * @param {object} eip712Message - The message object returned from Pear API
 * @returns {Promise<string>} - The signature
 */
export async function signLoginMessage(privateKey, eip712Message) {
    const wallet = new ethers.Wallet(privateKey);
    
    const domain = eip712Message.domain;
    const types = eip712Message.types;
    const value = eip712Message.message;

    const { EIP712Domain, ...typesWithoutDomain } = types;

    const signature = await wallet.signTypedData(domain, typesWithoutDomain, value);
    return signature;
}
