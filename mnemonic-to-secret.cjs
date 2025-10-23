// mnemonic-to-secret.js
const bip39 = require('bip39');
const ed25519 = require('ed25519-hd-key');
const { Keypair } = require('@solana/web3.js');
require('dotenv').config();

// Option A: Put MNEMONIC directly in .env as:
// MNEMONIC="word1 word2 ... word12"
// Or replace process.env.MNEMONIC with the string (only for a quick local run)
const mnemonic = process.env.MNEMONIC;
if (!mnemonic) {
  console.error('Set MNEMONIC in .env (your 12-word recovery phrase).');
  process.exit(1);
}

(async () => {
  try {
    // Convert mnemonic to seed (Buffer)
    const seed = await bip39.mnemonicToSeed(mnemonic); // Buffer
    // Derive the key for the standard Solana path m/44'/501'/0'/0'
    const derived = ed25519.derivePath("m/44'/501'/0'/0'", seed.toString('hex'));
    // derived.key is 32 bytes. Create Keypair from seed
    const keypair = Keypair.fromSeed(derived.key);

    console.log('Public Key:', keypair.publicKey.toBase58());

    // secretKey is a 64-byte Uint8Array — convert to JSON array for storing in .env
    const secretKeyArray = Array.from(keypair.secretKey);
    console.log('Secret Key (JSON array):', JSON.stringify(secretKeyArray));

    // Optional: print in base58 if you prefer (private key base58)
    // console.log('Secret Key (base58):', bs58.encode(keypair.secretKey));

  } catch (err) {
    console.error('Error deriving key:', err);
  }
})();
