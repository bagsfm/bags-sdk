import { beforeAll, describe, expect, test } from 'vitest';
import { LAMPORTS_PER_SOL, PublicKey, VersionedTransaction } from '@solana/web3.js';
import { getTestSdk } from '../helpers/sdk';
import { testEnv } from '../helpers/env';
import { ApiError } from '../../src/api/bags-client';
import type { CreateTokenInfoResponse } from '../../src/types/token-launch';

let tokenInfoResponse: CreateTokenInfoResponse;

beforeAll(async () => {
	const sdk = getTestSdk();

	tokenInfoResponse = await sdk.tokenLaunch.createTokenInfoAndMetadata({
		image: Buffer.from(testEnv.tokenLaunchImageBase64, 'base64'),
		name: testEnv.tokenLaunchName,
		symbol: testEnv.tokenLaunchSymbol,
		description: testEnv.tokenLaunchDescription,
		website: testEnv.tokenLaunchWebsite,
		telegram: testEnv.tokenLaunchTelegram,
		twitter: testEnv.tokenLaunchTwitter,
	});
});

describe('TokenLaunchService integration', () => {
	test('createTokenInfoAndMetadata returns token launch metadata', () => {
		expect(tokenInfoResponse).toBeDefined();
		expect(() => new PublicKey(tokenInfoResponse.tokenMint)).not.toThrow();
		expect(tokenInfoResponse.tokenLaunch).toBeDefined();
		expect(tokenInfoResponse.tokenLaunch.name).toContain(testEnv.tokenLaunchName);
	});

	test('createLaunchTransaction returns a versioned transaction', async () => {
		const sdk = getTestSdk();
		const transaction = await sdk.tokenLaunch.createLaunchTransaction({
			metadataUrl: tokenInfoResponse.tokenMetadata,
			tokenMint: new PublicKey(tokenInfoResponse.tokenMint),
			launchWallet: testEnv.launchWallet,
			initialBuyLamports: 0.001 * LAMPORTS_PER_SOL,
			configKey: testEnv.configKey
		});

		expect(transaction).toBeInstanceOf(VersionedTransaction);
	});

	test('createDammV2LaunchTransaction returns a launch transaction bundle', async () => {
		const sdk = getTestSdk();
		const result = await sdk.tokenLaunch.createDammV2LaunchTransaction({
			metadataUrl: tokenInfoResponse.tokenMetadata,
			tokenMint: new PublicKey(tokenInfoResponse.tokenMint),
			wallet: testEnv.launchWallet,
			quoteMint: testEnv.quoteMint,
		});

		expect(Array.isArray(result.transactions)).toBe(true);
		expect(result.transactions.length).toBeGreaterThan(0);
		expect(result.launch.tokenMint).toBe(tokenInfoResponse.tokenMint);
	});

	test('getDammV2VaultClaimables returns an array of vault balances', async () => {
		const sdk = getTestSdk();
		const vaults = await sdk.tokenLaunch.getDammV2VaultClaimables(testEnv.launchWallet);

		expect(Array.isArray(vaults)).toBe(true);
	});

	test('getDammV2SupportedQuoteTokens returns a list of quote tokens', async () => {
		const sdk = getTestSdk();
		const tokens = await sdk.tokenLaunch.getDammV2SupportedQuoteTokens();

		expect(Array.isArray(tokens)).toBe(true);

		if (tokens.length > 0) {
			const [first] = tokens;
			expect(() => new PublicKey(first.mint)).not.toThrow();
		}
	});

	test('getTokenLaunchesBulk preserves order and returns null for unknown mints', async () => {
		const sdk = getTestSdk();
		const unknownMint = PublicKey.unique();
		const tokenLaunches = await sdk.tokenLaunch.getTokenLaunchesBulk([
			new PublicKey(tokenInfoResponse.tokenMint),
			unknownMint,
		]);

		expect(tokenLaunches).toHaveLength(2);
		expect(tokenLaunches[0]?.tokenMint).toBe(tokenInfoResponse.tokenMint);
		expect(tokenLaunches[1]).toBeNull();
	});

	test('getTokenLaunch returns the token launch for a known mint', async () => {
		const sdk = getTestSdk();
		const tokenLaunch = await sdk.tokenLaunch.getTokenLaunch(new PublicKey(tokenInfoResponse.tokenMint));

		expect(tokenLaunch).not.toBeNull();
		expect(tokenLaunch?.tokenMint).toBe(tokenInfoResponse.tokenMint);
	});

	test('getDammV2Launches returns a paginated page of launches', async () => {
		const sdk = getTestSdk();
		const page = await sdk.tokenLaunch.getDammV2Launches({ limit: 5 });

		expect(Array.isArray(page.launches)).toBe(true);
		expect(page.launches.length).toBeLessThanOrEqual(5);
		expect(typeof page.hasMore).toBe('boolean');

		if (page.launches.length > 0) {
			const [first] = page.launches;
			expect(() => new PublicKey(first.tokenMint)).not.toThrow();
		}
	});

	test('claimDammV2Vault returns a claim transaction, or throws "Nothing to claim" for an empty vault', async () => {
		const sdk = getTestSdk();

		try {
			const result = await sdk.tokenLaunch.claimDammV2Vault({
				kind: 'partner',
				wallet: testEnv.launchWallet,
				quoteMint: testEnv.quoteMint,
			});

			expect(result.transaction).toBeInstanceOf(VersionedTransaction);
			expect(result.claimable.wallet).toBe(testEnv.launchWallet.toBase58());
		} catch (error) {
			expect(error).toBeInstanceOf(ApiError);
			expect((error as ApiError).status).toBe(400);
		}
	});

	test('getLaunchOptions lists both launch protocols', async () => {
		const sdk = getTestSdk();
		const options = await sdk.tokenLaunch.getLaunchOptions();

		expect(options.transactionFormat).toBe('v1');
		expect(options.launchProtocols.map((protocol) => protocol.launchProtocol).sort()).toEqual(['meteora', 'raydium']);

		for (const protocol of options.launchProtocols) {
			expect(typeof protocol.enabled).toBe('boolean');
			expect(protocol.quoteTokens.length).toBeGreaterThan(0);
			expect(() => new PublicKey(protocol.quoteTokens[0].mint)).not.toThrow();
		}
	});

	test('launch rejects fee claimers whose bps do not sum to 10000 with invalid_request', async () => {
		const sdk = getTestSdk();

		try {
			await sdk.tokenLaunch.launch({
				launchProtocol: 'meteora',
				wallet: testEnv.launchWallet,
				token: {
					name: testEnv.tokenLaunchName,
					symbol: testEnv.tokenLaunchSymbol,
					description: testEnv.tokenLaunchDescription,
					imageUrl: 'https://bags.fm/logo.webp',
				},
				feeClaimers: [{ wallet: testEnv.launchWallet, bps: 5000 }],
			});
			expect.unreachable('launch should reject an incomplete fee split');
		} catch (error) {
			expect(error).toBeInstanceOf(ApiError);
			expect((error as ApiError).status).toBe(400);
			expect((error as ApiError).data?.errorCode).toBe('invalid_request');
		}
	});

	test('getTokenLaunch returns null for an unknown mint', async () => {
		const sdk = getTestSdk();
		const tokenLaunch = await sdk.tokenLaunch.getTokenLaunch(PublicKey.unique());

		expect(tokenLaunch).toBeNull();
	});
});

