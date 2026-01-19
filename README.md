# Pear Protocol Trading Bot 🍐

A Telegram and Discord bot that allows users to execute pair trades and view positions on Pear Protocol directly from their chat interface. Built for the Pear Protocol Hackathon.

## Features

- **Pair Trading**: Execute Long/Short pair trades with one command.
- **Position Management**: View current open positions and PnL.
- **Secure Auth**: Uses EIP-712 wallet signatures for authentication.

## Prerequisites

- Node.js (v16+)
- A Telegram Bot Token (from [@BotFather](https://t.me/BotFather))
- An Ethereum Private Key (funded on Hyperliquid).

## How to run
- navigate to v1 `cd v1`
- add env variables 
- run `npm install`
-run `npm start`


### 💰 Funding Your Wallet (Mainnet)
The bot connects to the Pear Protocol **Mainnet**.
1.  Bridge **USDC** to **Arbitrum One**.
2.  Go to [Hyperliquid](https://app.hyperliquid.xyz/) and connect your wallet.
3.  **Deposit USDC** into your Hyperliquid account.
   *(Pear Protocol uses your Hyperliquid balance to execute trades).*

## Setup

1. **Clone the repository**
2. **Install dependencies**:
   