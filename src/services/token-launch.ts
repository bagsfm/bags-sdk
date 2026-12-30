import { createKeyPairFromBytes } from '@solana/keys';
import { getBase64EncodedWireTransaction, getSignatureFromTransaction, getTransactionDecoder, signTransaction } from '@solana/transactions';
import { Commitment, Connection, Keypair, PublicKey, VersionedTransaction } from '@solana/web3.js';
import { ApiError } from '../api/bags-client';
import { sleep } from '../utils/helpers';
import { BaseService } from './base';
import bs58 from 'bs58';
import {
	ClaimDammV2VaultParams,
	ClaimDammV2VaultResponse,
	ClaimDammV2VaultWireResponse,
	CreateDammV2LaunchTransactionParams,
	CreateDammV2LaunchTransactionResponse,
	CreateLaunchTransactionParams,
	CreateTokenInfoParams,
	CreateTokenInfoResponse,
	DammV2SupportedQuoteToken,
	DammV2VaultClaimable,
	GetDammV2LaunchesParams,
	GetDammV2LaunchesResponse,
	GetTokenLaunchBulkResponse,
	GetTokenLaunchResponse,
	LaunchOptionsResponse,
	LaunchParams,
	LaunchResponse,
} from '../types/token-launch';
import FormData from 'form-data';
import { prepareImageForFormData } from '../utils/image';
import { validateAndNormalizeCreateTokenInfoParams } from '../utils/validations';

export class TokenLaunchService extends BaseService {
	constructor(apiKey: string, connection: Connection, commitment: Commitment = 'processed') {
		super(apiKey, connection, commitment);
	}

	/**
	 * @deprecated For new launches use launch() and signAndSendLaunch().
	 *
	 * @param params The parameters for the token launch transaction
	 * @returns The token launch transaction
	 */
	async createLaunchTransaction(params: CreateLaunchTransactionParams): Promise<VersionedTransaction> {
		const encodedSignedTransaction = await this.bagsApiClient.post<string>('/token-launch/create-launch-transaction', {
			ipfs: params.metadataUrl,
			tokenMint: params.tokenMint.toBase58(),
			wallet: params.launchWallet.toBase58(),
			initialBuyLamports: params.initialBuyLamports,
			configKey: params.configKey.toBase58(),
			tipWallet: params.tipConfig ? params.tipConfig.tipWallet.toBase58() : undefined,
			tipLamports: params.tipConfig ? params.tipConfig.tipLamports : undefined,
		});

		const decodedSignedTransaction = bs58.decode(encodedSignedTransaction);
		const launchTransaction = VersionedTransaction.deserialize(decodedSignedTransaction);

		return launchTransaction;
	}

	/**
	 * @deprecated New launches include metadata in launch().
	 *
	 * Server requires an image. You can either:
	 * - provide an image file via `params.image` (uploaded to the EP), or
	 * - provide an `params.imageUrl` to reuse an existing image.
	 *
	 * Optionally, pass `params.metadataUrl` to reuse existing metadata and skip IPFS upload.
	 * If omitted, the server will generate and upload metadata to IPFS.
	 *
	 * @param params The parameters for the token info
	 * @returns The token info response
	 */
	async createTokenInfoAndMetadata(params: CreateTokenInfoParams): Promise<CreateTokenInfoResponse> {
		const normalized = validateAndNormalizeCreateTokenInfoParams(params);

		const formData = new FormData();

		if (normalized.kind === 'file') {
			const imageData = await prepareImageForFormData(normalized.image);
			formData.append('image', imageData.buffer, {
				filename: imageData.filename,
				contentType: imageData.contentType,
			});
		} else {
			formData.append('imageUrl', normalized.imageUrl);
		}

		formData.append('name', normalized.name);
		formData.append('symbol', normalized.symbol);
		formData.append('description', normalized.description);

		if (normalized.telegram) {
			formData.append('telegram', normalized.telegram);
		}
		if (normalized.website) {
			formData.append('website', normalized.website);
		}
		if (normalized.twitter) {
			formData.append('twitter', normalized.twitter);
		}
		if (normalized.metadataUrl) {
			formData.append('metadataUrl', normalized.metadataUrl);
		}

		const response = await this.bagsApiClient.post<CreateTokenInfoResponse>('/token-launch/create-token-info', formData, {
			headers: {
				...formData.getHeaders(),
			},
		});

		return response;
	}

	/**
	 * @deprecated Direct DAMM v2 creation was retired. Use launch() for a Meteora bonding curve.
	 *
	 * Builds the partially-signed transaction bundle that launches a token previously
	 * registered via `createTokenInfoAndMetadata` straight into a single-sided DAMM v2
	 * customizable pool (no DBC bonding curve, no migration). Every transaction in the
	 * bundle must be co-signed by `params.wallet` before submission.
	 *
	 * @param params The parameters for the DAMM v2 direct launch
	 * @returns The transaction bundle and launch details
	 */
	async createDammV2LaunchTransaction(params: CreateDammV2LaunchTransactionParams): Promise<CreateDammV2LaunchTransactionResponse> {
		const response = await this.bagsApiClient.post<CreateDammV2LaunchTransactionResponse>('/token-launch/damm-v2/create-transaction', {
			ipfs: params.metadataUrl,
			tokenMint: params.tokenMint.toBase58(),
			wallet: params.wallet.toBase58(),
			quoteMint: params.quoteMint.toBase58(),
			feeClaimerWallet: params.feeClaimerWallet?.toBase58(),
			initialBuyQuoteAmount: params.initialBuyQuoteAmount,
			partner: params.partner?.toBase58(),
		});

		return response;
	}

	/**
	 * Get DAMM v2 vault claimables
	 *
	 * Every non-empty partner/deployer aggregate vault balance for a wallet.
	 *
	 * @param wallet The partner/deployer wallet to look up
	 * @returns The claimable vault balances
	 */
	async getDammV2VaultClaimables(wallet: PublicKey): Promise<DammV2VaultClaimable[]> {
		const response = await this.bagsApiClient.get<{ vaults: DammV2VaultClaimable[] }>('/token-launch/damm-v2/vault-claimables', {
			params: {
				wallet: wallet.toBase58(),
			},
		});

		return response.vaults;
	}

	/**
	 * Get DAMM v2 supported quote tokens
	 *
	 * Every quote mint currently usable for DAMM v2 direct launches.
	 *
	 * @returns The supported quote tokens
	 */
	async getDammV2SupportedQuoteTokens(): Promise<DammV2SupportedQuoteToken[]> {
		const response = await this.bagsApiClient.get<{ tokens: DammV2SupportedQuoteToken[] }>('/token-launch/damm-v2/supported-quote-tokens');

		return response.tokens;
	}

	/**
	 * Get token launches in bulk
	 *
	 * Fetches token launch records for up to 100 token mints in one request. Results
	 * preserve input order, with `null` for a mint that has no launch record.
	 *
	 * @param tokenMints The token mints to look up (1-100 unique keys)
	 * @returns The token launch records, in the same order as `tokenMints`
	 */
	async getTokenLaunchesBulk(tokenMints: PublicKey[]): Promise<GetTokenLaunchBulkResponse> {
		const response = await this.bagsApiClient.post<GetTokenLaunchBulkResponse>('/token-launch/bulk', {
			tokenMints: tokenMints.map((tokenMint) => tokenMint.toBase58()),
		});

		return response;
	}

	/**
	 * Get a token launch by mint
	 *
	 * @param tokenMint The token mint to look up
	 * @returns The token launch record, or null if no launch exists for the mint
	 */
	async getTokenLaunch(tokenMint: PublicKey): Promise<GetTokenLaunchResponse> {
		const response = await this.bagsApiClient.get<GetTokenLaunchResponse>('/token-launch', {
			params: {
				tokenMint: tokenMint.toBase58(),
			},
		});

		return response;
	}

	/**
	 * Get confirmed DAMM v2 direct launches
	 *
	 * Newest-first, paginated list of confirmed DAMM v2 direct launches, optionally filtered
	 * by quote mint.
	 *
	 * @param params Pagination and filter options
	 * @returns The page of launches
	 */
	async getDammV2Launches(params: GetDammV2LaunchesParams = {}): Promise<GetDammV2LaunchesResponse> {
		const response = await this.bagsApiClient.get<GetDammV2LaunchesResponse>('/token-launch/damm-v2/launches', {
			params: {
				limit: params.limit,
				quoteMint: params.quoteMint?.toBase58(),
				cursor: params.cursor,
			},
		});

		return response;
	}

	/**
	 * Claim a DAMM v2 partner/deployer vault
	 *
	 * Sweeps the caller's partner or deployer aggregate vault for a quote mint to their
	 * wallet. The returned transaction is gas-sponsored: the gas sponsor is the fee payer,
	 * and `params.wallet` only needs to co-sign as the authorizer. Throws if the vault is
	 * empty ("Nothing to claim").
	 *
	 * @param params The vault to claim
	 * @returns The claim transaction and the claimable balance it sweeps
	 */
	async claimDammV2Vault(params: ClaimDammV2VaultParams): Promise<ClaimDammV2VaultResponse> {
		const response = await this.bagsApiClient.post<ClaimDammV2VaultWireResponse>('/token-launch/damm-v2/claim-vault', {
			kind: params.kind,
			wallet: params.wallet.toBase58(),
			quoteMint: params.quoteMint.toBase58(),
		});

		const decodedTransaction = bs58.decode(response.transaction);

		return {
			transaction: VersionedTransaction.deserialize(decodedTransaction),
			claimable: response.claimable,
		};
	}

	/** Discover enabled launch protocols, quotes, modes and fee recipients. */
	async getLaunchOptions(): Promise<LaunchOptionsResponse> {
		return this.bagsApiClient.get<LaunchOptionsResponse>('/launch/options');
	}

	/**
	 * Reserve a mint and build partially signed v1 transactions. Keep launch.tokenMint
	 * (or ApiError.data.tokenMint) to resume with the same request after a failure.
	 */
	async launch({ image, initialBuyAmount, ...params }: LaunchParams): Promise<LaunchResponse> {
		// PublicKey.toJSON() encodes addresses as base58, including nested fee claimers.
		const body = { ...params, initialBuyAmount: initialBuyAmount?.toString() };
		if (image === undefined) {
			return this.bagsApiClient.post<LaunchResponse>('/launch', body);
		}

		const { buffer, filename, contentType } = await prepareImageForFormData(image);
		const form = new FormData();
		form.append('payload', JSON.stringify(body));
		form.append('image', buffer, { filename, contentType });
		return this.bagsApiClient.post<LaunchResponse>('/launch', form, { headers: form.getHeaders() });
	}

	/** Co-sign each v1 stage without changing the message and confirm it before the next. */
	async signAndSendLaunch(plan: LaunchResponse, launcher: Keypair): Promise<string[]> {
		if (plan.contractVersion !== 1 || plan.transactions[plan.transactions.length - 1]?.kind !== 'launch') {
			throw new Error('Invalid launch plan');
		}
		if (!globalThis.crypto?.subtle) throw new Error('Launch signing requires Web Crypto (Node.js 22.12+).');
		const key = await createKeyPairFromBytes(launcher.secretKey);
		const signatures = new Map<string, string>();
		for (const stage of plan.transactions) {
			if (stage.format !== 'v1' || stage.encoding !== 'base64' || signatures.has(stage.id) || stage.dependsOn.some((id) => !signatures.has(id))) {
				throw new Error(`Invalid launch stage: ${stage.id}`);
			}
			if (stage.requiredSigners.length !== 1 || stage.requiredSigners[0] !== launcher.publicKey.toBase58()) {
				throw new Error(`Unexpected signer for ${stage.id}`);
			}

			const tx = getTransactionDecoder().decode(Buffer.from(stage.transaction, 'base64'));
			if (!Object.entries(tx.signatures).some(([address, signature]) => address === stage.requiredSigners[0] && signature === null)) {
				throw new Error(`Missing launcher signature slot for ${stage.id}`);
			}
			const digest = await globalThis.crypto.subtle.digest('SHA-256', tx.messageBytes.slice());
			if (tx.messageBytes[0] !== 0x81 || Buffer.from(digest).toString('hex') !== stage.messageSha256) {
				throw new Error(`Invalid v1 message for ${stage.id}`);
			}
			const lastValidBlockHeight = Number(stage.lifetime.lastValidBlockHeight);
			if (!Number.isSafeInteger(lastValidBlockHeight) || lastValidBlockHeight <= 0) {
				throw new Error(`Invalid block height for ${stage.id}`);
			}
			const signed = await signTransaction([key], tx);
			const signature = getSignatureFromTransaction(signed);
			try {
				await this.sendLaunchStage(signature, getBase64EncodedWireTransaction(signed), lastValidBlockHeight);
			} catch (error) {
				throw new Error(`Launch stage ${stage.id} failed (${signature}): ${error instanceof Error ? error.message : String(error)}`);
			}
			signatures.set(stage.id, signature);
		}
		return [...signatures.values()];
	}

	private async sendLaunchStage(signature: string, transaction: string, lastValidBlockHeight: number): Promise<void> {
		const payload = { transaction, encoding: 'base64' };
		let relayAt = 0;
		// Bound the wait even if the RPC keeps returning a stale height or status.
		const maxPolls = 90;
		for (let poll = 0; poll < maxPolls; poll++) {
			const expired = (await this.connection.getBlockHeight('confirmed')) > lastValidBlockHeight;
			if (expired) relayAt = Infinity;
			if (Date.now() >= relayAt) {
				const sent = await this.bagsApiClient.post<string>('/solana/send-transaction', payload).catch((error) => {
					if (!(error instanceof ApiError)) throw error;
					if (error.status !== undefined && error.status < 500 && ![408, 425, 429].includes(error.status)) {
						if (poll === 0) throw error;
						// A rejected resend says nothing about an earlier broadcast. Poll without sending again.
						relayAt = Infinity;
					} else {
						relayAt = getRelayRetryAt(error.retryAfter, error.data?.resetTime);
					}
					return null;
				});
				if (sent !== null && sent !== signature) throw new Error('Unexpected transaction signature');
			}
			await sleep(2000);

			// A landed transaction can finalize after the blockhash expires.
			const {
				value: [status],
			} = await this.connection.getSignatureStatuses([signature]);
			if (status?.err) throw new Error(JSON.stringify(status.err));
			if (status?.confirmationStatus === 'finalized') return;
			if (status?.confirmationStatus === 'confirmed') {
				if (this.commitment !== 'finalized') return;
				relayAt = Infinity;
			}
			if (expired && !status) throw new Error('Blockhash expired before confirmation');
		}
		throw new Error('Timed out waiting for confirmation. Check the signature before resuming.');
	}
}

function getRelayRetryAt(retryAfter: string | undefined, resetTime: unknown): number {
	// Retry-After can be a delay. Bags resetTime is always an absolute time.
	if (retryAfter) {
		if (/^\d+$/.test(retryAfter)) return Date.now() + Number(retryAfter) * 1000;
		const date = Date.parse(retryAfter);
		if (Number.isFinite(date)) return date;
	}
	if (typeof resetTime === 'number') return resetTime * 1000;
	if (typeof resetTime !== 'string') return 0;
	return /^\d+$/.test(resetTime) ? Number(resetTime) * 1000 : Date.parse(resetTime) || 0;
}
