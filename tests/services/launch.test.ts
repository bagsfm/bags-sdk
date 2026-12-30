import { createHash } from 'node:crypto';
import { createKeyPairFromBytes } from '@solana/keys';
import { compileTransaction, getBase64EncodedWireTransaction, getSignatureFromTransaction, getTransactionDecoder, partiallySignTransaction } from '@solana/transactions';
import { Connection, Keypair, PublicKey, type SignatureStatus } from '@solana/web3.js';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as helpers from '../../src/utils/helpers';
import { ApiError, BagsApiClient } from '../../src/api/bags-client';
import { TokenLaunchService } from '../../src/services/token-launch';
import type { LaunchParams, LaunchResponse, LaunchTransactionStage } from '../../src/types';

const launcher = Keypair.generate();
const wallet = launcher.publicKey;
const connection = new Connection('http://localhost:8899');
const service = new TokenLaunchService('test', connection);
const params: LaunchParams = {
	launchProtocol: 'meteora',
	wallet,
	token: { name: 'Test', symbol: 'TEST', description: 'Test' },
	feeClaimers: [
		{ wallet, bps: 5000 },
		{ platform: 'twitter', username: 'test', bps: 5000 },
	],
	initialBuyAmount: 123n,
};

const confirmed: SignatureStatus = { slot: 1, confirmations: 1, err: null, confirmationStatus: 'confirmed' };
const result = (status: SignatureStatus | null) => ({ context: { slot: 1 }, value: [status] });

beforeEach(() => {
	vi.spyOn(helpers, 'sleep').mockResolvedValue();
	vi.spyOn(connection, 'getSignatureStatuses').mockResolvedValue(result(confirmed));
	vi.spyOn(connection, 'getBlockHeight').mockResolvedValue(100);
});

afterEach(() => {
	vi.restoreAllMocks();
});

test('fetches options and posts JSON with base58 wallets and raw quote units', async () => {
	const get = vi.spyOn(BagsApiClient.prototype, 'get').mockResolvedValue({});
	await service.getLaunchOptions();
	expect(get).toHaveBeenCalledWith('/launch/options');
	const post = vi.spyOn(BagsApiClient.prototype, 'post').mockResolvedValue({});
	await service.launch({ ...params, token: { ...params.token, imageUrl: 'https://example.com/image.png' }, partner: { wallet }, tokenMint: wallet });
	const [url, body] = post.mock.calls[0];
	expect(url).toBe('/launch');
	expect(JSON.parse(JSON.stringify(body))).toMatchObject({
		wallet: wallet.toBase58(),
		tokenMint: wallet.toBase58(),
		partner: { wallet: wallet.toBase58() },
		initialBuyAmount: '123',
		feeClaimers: [{ wallet: wallet.toBase58(), bps: 5000 }, params.feeClaimers[1]],
	});
});

test('uploads a separate file and JSON payload', async () => {
	const post = vi.spyOn(BagsApiClient.prototype, 'post').mockResolvedValue({});
	await service.launch({ ...params, image: Buffer.from('file-content') });
	const body = post.mock.calls[0][1].getBuffer().toString();
	expect(body).toContain('name="payload"');
	expect(body).toContain('"initialBuyAmount":"123"');
	expect(body).toContain('name="image"');
	expect(body).toContain('file-content');
});

async function stage(kind: 'config' | 'launch', dependsOn: string[] = []): Promise<LaunchTransactionStage> {
	const payer = Keypair.generate();
	const blockhash = PublicKey.unique().toBase58();
	type Address = Parameters<typeof compileTransaction>[0]['feePayer']['address'];
	const message = {
		version: 1,
		feePayer: { address: payer.publicKey.toBase58() as Address },
		lifetimeConstraint: { blockhash, lastValidBlockHeight: 123n },
		instructions: [{ programAddress: PublicKey.default.toBase58() as Address, accounts: [{ address: wallet.toBase58() as Address, role: 3 }] }],
	} as const;
	const tx = compileTransaction(message);
	const partial = await partiallySignTransaction([await createKeyPairFromBytes(payer.secretKey)], tx);
	return {
		id: kind,
		kind,
		dependsOn,
		format: 'v1',
		encoding: 'base64',
		requiredSigners: [wallet.toBase58()],
		transaction: getBase64EncodedWireTransaction(partial),
		messageSha256: createHash('sha256').update(tx.messageBytes.slice()).digest('hex'),
		lifetime: { blockhash, lastValidBlockHeight: '123' },
	};
}

test('preserves existing signatures and confirms each v1 stage before sending the next', async () => {
	const transactions = [await stage('config'), await stage('launch', ['config'])];
	const events: string[] = [];
	const post = vi.spyOn(BagsApiClient.prototype, 'post').mockImplementation(async (url, body) => {
		expect(url).toBe('/solana/send-transaction');
		expect(body.encoding).toBe('base64');
		const signed = getTransactionDecoder().decode(Buffer.from(body.transaction, 'base64'));
		expect(Object.values(signed.signatures).every(Boolean)).toBe(true);
		events.push('send');
		return getSignatureFromTransaction(signed);
	});
	vi.mocked(connection.getSignatureStatuses).mockImplementation(async ([signature]) => {
		expect(signature).toEqual(getSignatureFromTransaction(getTransactionDecoder().decode(Buffer.from(transactions[post.mock.calls.length - 1].transaction, 'base64'))));
		events.push('confirm');
		return result(confirmed);
	});
	const signatures = await service.signAndSendLaunch({ contractVersion: 1, transactions } as LaunchResponse, launcher);
	expect(signatures).toEqual(transactions.map((s) => getSignatureFromTransaction(getTransactionDecoder().decode(Buffer.from(s.transaction, 'base64')))));
	expect(events).toEqual(['send', 'confirm', 'send', 'confirm']);
	expect(post).toHaveBeenCalledTimes(2);
});

test('stops before submitting an altered message, wrong signer or unmet dependency', async () => {
	const post = vi.spyOn(BagsApiClient.prototype, 'post').mockResolvedValue('');
	const tx = await stage('launch');
	const changes: Partial<LaunchTransactionStage>[] = [{ messageSha256: 'invalid' }, { requiredSigners: [] }, { dependsOn: ['missing'] }];
	for (const change of changes) {
		await expect(service.signAndSendLaunch({ contractVersion: 1, transactions: [{ ...tx, ...change }] } as LaunchResponse, launcher)).rejects.toThrow();
	}
	expect(post).not.toHaveBeenCalled();
});

test('does not send the launch after a failed config transaction', async () => {
	const transactions = [await stage('config'), await stage('launch', ['config'])];
	const config = getTransactionDecoder().decode(Buffer.from(transactions[0].transaction, 'base64'));
	const post = vi.spyOn(BagsApiClient.prototype, 'post').mockResolvedValue(getSignatureFromTransaction(config));
	vi.mocked(connection.getSignatureStatuses).mockResolvedValue({ context: { slot: 1 }, value: [{ ...confirmed, err: 'BlockhashNotFound' }] });
	await expect(service.signAndSendLaunch({ contractVersion: 1, transactions } as LaunchResponse, launcher)).rejects.toThrow('BlockhashNotFound');
	expect(post).toHaveBeenCalledTimes(1);
});

test('does not submit an expired launch', async () => {
	const transactions = [await stage('launch')];
	vi.mocked(connection.getBlockHeight).mockResolvedValue(124);
	vi.mocked(connection.getSignatureStatuses).mockResolvedValue(result(null));
	const post = vi.spyOn(BagsApiClient.prototype, 'post').mockResolvedValue('');
	await expect(service.signAndSendLaunch({ contractVersion: 1, transactions } as LaunchResponse, launcher)).rejects.toThrow('expired');
	expect(post).not.toHaveBeenCalled();
});

test('retries identical bytes after a lost response without WebSockets', async () => {
	const transactions = [await stage('launch')];
	const signature = getSignatureFromTransaction(getTransactionDecoder().decode(Buffer.from(transactions[0].transaction, 'base64')));
	const post = vi.spyOn(BagsApiClient.prototype, 'post').mockRejectedValueOnce(new ApiError('timeout', {})).mockResolvedValue(signature);
	vi.mocked(connection.getSignatureStatuses).mockResolvedValueOnce(result(null));
	await expect(service.signAndSendLaunch({ contractVersion: 1, transactions } as LaunchResponse, launcher)).resolves.toEqual([signature]);
	expect(post).toHaveBeenCalledTimes(2);
	expect(post.mock.calls[1]).toEqual(post.mock.calls[0]);
});

test('checks for a late confirmation at expiry after a relay 5xx', async () => {
	const transactions = [await stage('launch')];
	const post = vi.spyOn(BagsApiClient.prototype, 'post').mockRejectedValue(new ApiError('Bad gateway', {}, 502));
	vi.mocked(connection.getBlockHeight).mockResolvedValueOnce(123).mockResolvedValue(124);
	vi.mocked(connection.getSignatureStatuses).mockResolvedValueOnce(result(null));
	await expect(service.signAndSendLaunch({ contractVersion: 1, transactions } as LaunchResponse, launcher)).resolves.toHaveLength(1);
	expect(post).toHaveBeenCalledTimes(1);
});

test('waits for finalization without resending when a confirmed stage outlives the blockhash', async () => {
	const finalized = new TokenLaunchService('test', connection, 'finalized');
	const transactions = [await stage('launch')];
	const signature = getSignatureFromTransaction(getTransactionDecoder().decode(Buffer.from(transactions[0].transaction, 'base64')));
	const post = vi.spyOn(BagsApiClient.prototype, 'post').mockResolvedValue(signature);
	vi.mocked(connection.getBlockHeight).mockResolvedValueOnce(123).mockResolvedValue(124);
	vi.mocked(connection.getSignatureStatuses)
		.mockResolvedValueOnce(result(confirmed))
		.mockResolvedValueOnce(result(confirmed))
		.mockResolvedValue({ context: { slot: 3 }, value: [{ ...confirmed, confirmationStatus: 'finalized', confirmations: null }] });
	await expect(finalized.signAndSendLaunch({ contractVersion: 1, transactions } as LaunchResponse, launcher)).resolves.toEqual([signature]);
	expect(post).toHaveBeenCalledTimes(1);
	expect(helpers.sleep).toHaveBeenCalledTimes(3);
});

test('includes the signed transaction ID and stops on rejection or a different signature', async () => {
	const transactions = [await stage('launch')];
	const signature = getSignatureFromTransaction(getTransactionDecoder().decode(Buffer.from(transactions[0].transaction, 'base64')));
	const post = vi
		.spyOn(BagsApiClient.prototype, 'post')
		.mockRejectedValueOnce(new ApiError('Forbidden', {}, 403))
		.mockResolvedValue('different');
	for (const reason of ['Forbidden', 'Unexpected transaction signature']) {
		await expect(service.signAndSendLaunch({ contractVersion: 1, transactions } as LaunchResponse, launcher)).rejects.toThrow(`(${signature}): ${reason}`);
	}
	expect(post).toHaveBeenCalledTimes(2);
	expect(connection.getSignatureStatuses).not.toHaveBeenCalled();
});

test('keeps checking a possible broadcast after a rejected resend', async () => {
	const transactions = [await stage('launch')];
	const signature = getSignatureFromTransaction(getTransactionDecoder().decode(Buffer.from(transactions[0].transaction, 'base64')));
	const post = vi
		.spyOn(BagsApiClient.prototype, 'post')
		.mockRejectedValueOnce(new ApiError('Bad gateway', {}, 502))
		.mockRejectedValue(new ApiError('Already processed', {}, 400));
	vi.mocked(connection.getSignatureStatuses).mockResolvedValueOnce(result(null)).mockResolvedValueOnce(result(null));
	await expect(service.signAndSendLaunch({ contractVersion: 1, transactions } as LaunchResponse, launcher)).resolves.toEqual([signature]);
	expect(post).toHaveBeenCalledTimes(2);
	expect(post.mock.calls[0]).toEqual(post.mock.calls[1]);
	expect(connection.getSignatureStatuses).toHaveBeenCalledTimes(3);
});

test('stops polling a stale processed signature after expiry', async () => {
	const transactions = [await stage('launch')];
	const signature = getSignatureFromTransaction(getTransactionDecoder().decode(Buffer.from(transactions[0].transaction, 'base64')));
	const post = vi.spyOn(BagsApiClient.prototype, 'post').mockResolvedValue(signature);
	vi.mocked(connection.getBlockHeight).mockResolvedValueOnce(123).mockResolvedValue(124);
	vi.mocked(connection.getSignatureStatuses).mockImplementation(async () => {
		if (vi.mocked(connection.getSignatureStatuses).mock.calls.length > 100) throw new Error('Unbounded polling');
		return { context: { slot: 3 }, value: [{ ...confirmed, confirmationStatus: 'processed' }] };
	});
	await expect(service.signAndSendLaunch({ contractVersion: 1, transactions } as LaunchResponse, launcher)).rejects.toThrow(`(${signature}): Timed out`);
	expect(post).toHaveBeenCalledTimes(1);
});

const resetAt = Date.parse('2026-01-01T00:00:06Z');
test.each([
	{ hint: 'Retry-After seconds', retryAfter: '4', resetTime: resetAt / 1000 + 60 },
	{ hint: 'Retry-After date', retryAfter: new Date(resetAt).toUTCString() },
	{ hint: 'Unix resetTime', resetTime: resetAt / 1000 },
	{ hint: 'string Unix resetTime', resetTime: String(resetAt / 1000) },
	{ hint: 'ISO resetTime', resetTime: new Date(resetAt).toISOString() },
])('polls until $hint and resends identical bytes', async ({ retryAfter, resetTime }) => {
	const transactions = [await stage('launch')];
	const signature = getSignatureFromTransaction(getTransactionDecoder().decode(Buffer.from(transactions[0].transaction, 'base64')));
	const limited = Object.assign(new ApiError('Rate limited', {}, 429, { resetTime }), { retryAfter });
	const post = vi.spyOn(BagsApiClient.prototype, 'post').mockRejectedValueOnce(new ApiError('Lost reply', {})).mockRejectedValueOnce(limited).mockResolvedValue(signature);
	let now = resetAt - 6000;
	vi.spyOn(Date, 'now').mockImplementation(() => now);
	vi.mocked(helpers.sleep).mockImplementation(async (ms) => {
		now += ms;
	});
	vi.mocked(connection.getSignatureStatuses).mockImplementation(async () => result(now >= resetAt + 2000 ? confirmed : null));
	await expect(service.signAndSendLaunch({ contractVersion: 1, transactions } as LaunchResponse, launcher)).resolves.toEqual([signature]);
	expect(post).toHaveBeenCalledTimes(3);
	expect(post.mock.calls[2]).toEqual(post.mock.calls[0]);
	expect(connection.getSignatureStatuses).toHaveBeenCalledTimes(4);
});
