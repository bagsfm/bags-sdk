import { PublicKey, VersionedTransaction } from '@solana/web3.js';
import { BAGS_CONFIG_TYPE, TransactionTipConfig } from './api';
import type { ImageInput } from '../utils/image';

export type GetOrCreateConfigResponse = {
	transaction: VersionedTransaction | null;
	configKey: PublicKey;
};

export type CreateFeeShareConfigResponse = {
	transaction: VersionedTransaction;
	configKey: PublicKey;
};

export interface CreateLaunchTransactionParams {
	metadataUrl: string;
	tokenMint: PublicKey;
	launchWallet: PublicKey;
	initialBuyLamports: number;
	configKey: PublicKey;
	tipConfig?: TransactionTipConfig;
}

export interface CreateDammV2LaunchTransactionParams {
	/** Metadata URI from `createTokenInfoAndMetadata`. */
	metadataUrl: string;
	/** Mint from `createTokenInfoAndMetadata`. */
	tokenMint: PublicKey;
	/** Launch wallet; fee payer and signer of every transaction in the bundle. */
	wallet: PublicKey;
	/** Badged quote mint (see `getDammV2SupportedQuoteTokens`). */
	quoteMint: PublicKey;
	/** Receives the 50% fee position NFT; defaults to `wallet`. */
	feeClaimerWallet?: PublicKey;
	/** Initial buy amount in quote mint base units; `wallet` must already hold this quote balance at build time. */
	initialBuyQuoteAmount?: number;
	/** Existing PartnerConfig wallet to attach to the custody (its global bps applies). */
	partner?: PublicKey;
}

export type DammV2LaunchTransactionBundleItemType = 'LUT_SETUP' | 'CREATE_TOKEN' | 'LAUNCH' | 'LUT_DEACTIVATE' | 'LUT_CLOSE';

export interface DammV2LaunchTransactionBundleItem {
	/** Which step of the launch bundle this transaction performs. */
	type: DammV2LaunchTransactionBundleItemType;
	/** Base58-encoded serialized transaction. */
	transaction: string;
}

export interface DammV2LaunchDetails {
	tokenMint: string;
	quoteMint: string;
	quoteTokenProgram: string;
	pool: string;
	treasuryPositionNftMint: string;
	feeClaimerPositionNftMint: string;
	feeClaimerWallet: string;
	lookupTable: string;
	positionCustody: string;
	custodyAuthority: string;
	launchPriceQuotePerToken: number;
	impliedLaunchFdvUsd: number;
}

export interface CreateDammV2LaunchTransactionResponse {
	/** Ordered transaction bundle; each must be co-signed by `wallet` before submission. */
	transactions: DammV2LaunchTransactionBundleItem[];
	launch: DammV2LaunchDetails;
}

/**
 * Parameters for creating token info and (optionally) uploading metadata.
 *
 * Exactly one of `image` or `imageUrl` must be provided at compile-time.
 * Optionally, `metadataUrl` can be provided to bypass metadata upload.
 */
export type CreateTokenInfoParams = (
	| {
			image: ImageInput;
			imageUrl?: never;
	  }
	| {
			image?: never;
			imageUrl: string;
	  }
) & {
	name: string;
	symbol: string;
	description: string;
	telegram?: string;
	twitter?: string;
	website?: string;
	/**
	 * Optional: Provide an existing metadata URL (e.g., IPFS/Arweave).
	 * If omitted, the server will create and upload metadata for you.
	 */
	metadataUrl?: string;
};

export enum TokenLaunchStatus {
	PRE_LAUNCH = 'PRE_LAUNCH',
	PRE_GRAD = 'PRE_GRAD',
	MIGRATING = 'MIGRATING',
	MIGRATED = 'MIGRATED',
}

export interface BagsLaunchPadTokenLaunch {
	userId: string | null;
	name: string;
	symbol: string;
	description: string;
	telegram: string | null;
	twitter: string | null;
	website: string | null;
	image: string;
	tokenMint: string;
	status: TokenLaunchStatus;
	launchWallet: string | null;
	launchSignature: string | null;
	/** Launch transaction account keys. */
	accountKeys: string[] | null;
	/** Number of required launch transaction signers. */
	numRequiredSigners: number | null;
	/** Creator fee in basis points. */
	creatorFeeBps: number | null;
	uri: string | null;
	/** Meteora DBC pool address. */
	dbcPoolKey: string | null;
	/** Meteora DBC config address. */
	dbcConfigKey: string | null;
	/** DBC launch mode. `null` when the token has no `dbcConfigKey` (pre-launch or DAMM v2 direct). */
	bagsConfigType: (typeof BAGS_CONFIG_TYPE)[keyof typeof BAGS_CONFIG_TYPE] | null;
	/** DAMM v2 pool address. */
	dammV2PoolKey: string | null;
	/** Launch mechanism; `null` means legacy DBC. */
	launchType: string | null;
	/** DAMM v2 direct quote mint. */
	quoteMint: string | null;
	/** Treasury position NFT mint. */
	dammV2TreasuryPositionNftMint: string | null;
	/** Fee claimer position NFT mint. */
	dammV2FeeClaimerPositionNftMint: string | null;
	/** Fee claimer wallet. */
	feeClaimerWallet: string | null;
	/** Address lookup table used by the launch. */
	dammV2LookupTable: string | null;
	/** DAMM v2 position custody account. */
	dammV2PositionCustody: string | null;
	/** Authority for the DAMM v2 custody account. */
	dammV2CustodyAuthority: string | null;
	/** Optional custody partner wallet. */
	dammV2Partner: string | null;
	/** Optional custody deployer wallet. */
	dammV2Deployer: string | null;
	/** Deployer fee collection mode. */
	dammV2DeployerFeeCollectionMode: number | null;
	/** Deployer platform fee in basis points. */
	dammV2DeployerPlatformBps: number | null;
	/** Deployer claimer fee in basis points. */
	dammV2DeployerClaimersBps: number | null;
	createdAt: string;
	updatedAt: string;
}

export type TokenLaunchResponseItem = Omit<BagsLaunchPadTokenLaunch, 'userId'>;

export type DammV2DirectLaunch = Omit<BagsLaunchPadTokenLaunch, 'userId'>;

export interface GetDammV2LaunchesParams {
	/** Page size, 1-100. Defaults to 20 server-side. */
	limit?: number;
	/** Base58 quote mint to filter launches by. */
	quoteMint?: PublicKey;
	/** Cursor from a previous response's `nextCursor`. Omit for the first page. */
	cursor?: string;
}

export interface GetDammV2LaunchesResponse {
	/** Confirmed DAMM v2 direct launches, newest first. */
	launches: DammV2DirectLaunch[];
	/** True when another page of results exists. */
	hasMore: boolean;
	/** Cursor to pass as `cursor` to fetch the next page, or null on the last page. */
	nextCursor: string | null;
}

export interface CreateTokenInfoResponse {
	tokenMint: string;
	tokenMetadata: string;
	tokenLaunch: BagsLaunchPadTokenLaunch;
}

type FeeShareUser = {
	wallet: PublicKey;
	bps: number;
};

export type CreateFeeShareConfigParams = {
	/* This has to be 2 user and 10000 in total */
	users: Array<FeeShareUser>;
	payer: PublicKey;
	baseMint: PublicKey;
	/* This needs to be wSOL mint atm */
	quoteMint: PublicKey;
	tipConfig?: TransactionTipConfig;
};

export type NormalizedCreateTokenInfoParams =
	/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
	| ({ kind: 'file'; image: any } & {
			name: string;
			symbol: string;
			description: string;
			telegram?: string;
			twitter?: string;
			website?: string;
			metadataUrl?: string;
	  })
	| ({ kind: 'url'; imageUrl: string } & {
			name: string;
			symbol: string;
			description: string;
			telegram?: string;
			twitter?: string;
			website?: string;
			metadataUrl?: string;
	  });

export type NormalizedCreateFeeShareConfigParams = {
	basisPointsArray: Array<number>;
	payer: string;
	baseMint: string;
	partner?: string;
	partnerConfig?: string;
	claimersArray: Array<string>;
	tipWallet?: string;
	tipLamports?: number;
	additionalLookupTables?: Array<string>;
	admin?: string;
	bagsConfigType?: (typeof BAGS_CONFIG_TYPE)[keyof typeof BAGS_CONFIG_TYPE];
	enableFirstSwapWithMinFee?: boolean;
};

export interface DammV2SupportedQuoteToken {
	/** Quote mint public key. */
	mint: string;
	/** Token program that owns the mint (`Tokenkeg...` or `TokenzQd...`). */
	tokenProgram: string;
	decimals: number;
	/** Token 2022 on-chain name, or `null` when the mint has no TokenMetadata extension. */
	name: string | null;
	/** Token 2022 on-chain symbol, or `null` when the mint has no TokenMetadata extension. */
	symbol: string | null;
	/** Token 2022 metadata JSON URI, or `null` when the mint has no TokenMetadata extension. */
	uri: string | null;
	/** Token image URL, or `null` when neither a CDN image nor an image URI is set. */
	image: string | null;
}

export type DammV2VaultKind = 'partner' | 'deployer';

export interface DammV2VaultClaimable {
	/** Which aggregate vault this balance belongs to. */
	kind: DammV2VaultKind;
	/** Public key of the partner/deployer wallet. */
	wallet: string;
	/** Public key of the quote mint this vault is denominated in. */
	quoteMint: string;
	/** Decimals of the quote mint. */
	quoteDecimals: number;
	/** Public key of the vault's associated token account. */
	vaultAta: string;
	/** Claimable balance in quote mint base units. */
	claimableAmount: number;
	/** Claimable balance in whole quote tokens. */
	claimableDisplayAmount: number;
}

export interface ClaimDammV2VaultParams {
	/** Which aggregate vault to sweep. */
	kind: DammV2VaultKind;
	/** The partner/deployer wallet whose vault is being swept (also the destination). */
	wallet: PublicKey;
	/** Quote mint of the vault to sweep. */
	quoteMint: PublicKey;
}

export interface ClaimDammV2VaultResponse {
	/**
	 * Gas-sponsored transaction that drains the vault to the wallet's ATA. The gas sponsor
	 * is the fee payer; `params.wallet` only needs to co-sign as the authorizer.
	 */
	transaction: VersionedTransaction;
	claimable: DammV2VaultClaimable;
}

/** @internal Wire shape before the transaction is decoded. */
export interface ClaimDammV2VaultWireResponse {
	transaction: string;
	claimable: DammV2VaultClaimable;
}

export type GetTokenLaunchResponse = TokenLaunchResponseItem | null;

export type GetTokenLaunchBulkResponse = Array<TokenLaunchResponseItem | null>;

/** Launchpad a `POST /launch` request targets. */
export type LaunchProtocol = 'meteora' | 'raydium';

/** Social platforms whose usernames resolve to a fee claimer wallet on `POST /launch`. */
export type LaunchClaimerPlatform = 'twitter' | 'tiktok' | 'kick' | 'github' | 'moltbook' | 'domain';

/** Bags Payout platforms; such a claimer must be the only one, at 10000 bps. */
export type LaunchPayoutPlatform = 'venmo' | 'cashapp' | 'xmoney';

export interface LaunchOptionsQuoteToken {
	mint: string;
	/** `null` when no token metadata names the mint. */
	symbol: string | null;
	decimals: number;
	/** Mode ids a launch with this quote accepts; empty for Raydium. */
	modes: string[];
}

export interface LaunchOptionsMode {
	id: string;
	name: string;
	default: boolean;
}

export interface LaunchOptionsProtocol {
	launchProtocol: LaunchProtocol;
	/** Whether `POST /launch` currently accepts this protocol. */
	enabled: boolean;
	quoteTokens: LaunchOptionsQuoteToken[];
	modes: LaunchOptionsMode[];
	maxFeeClaimers: number;
	/** Fee claimers besides the launcher that fit one transaction without extra options. A hint only. */
	singleTransactionFeeClaimers: number;
	/** Whether Bags Payout fee claimers are accepted. */
	payout: boolean;
	/** Lamports the launcher needs for rent and fees at one claimer, as a decimal string. */
	minimumLauncherLamports: string | null;
}

export interface LaunchOptionsResponse {
	transactionFormat: 'v1';
	launchProtocols: LaunchOptionsProtocol[];
	feeClaimerPlatforms: LaunchClaimerPlatform[];
	payoutPlatforms: LaunchPayoutPlatform[];
}

export interface LaunchTokenParams {
	/** 1 to 32 UTF-8 bytes. */
	name: string;
	/** 1 to 10 UTF-8 bytes; `BAGS` and `FINN` are reserved. */
	symbol: string;
	/** Required unless `metadataUri` is given. */
	description?: string;
	twitter?: string;
	telegram?: string;
	website?: string;
	/** https URL of the image. Give exactly one of `image`, `token.imageUrl` and `token.metadataUri`. */
	imageUrl?: string;
	/** Ready https metadata URI, used on chain as given (at most 200 bytes). */
	metadataUri?: string;
}

export type LaunchFeeClaimerParam = { wallet: PublicKey; bps: number } | { platform: LaunchClaimerPlatform | LaunchPayoutPlatform; username: string; bps: number };

export interface LaunchParams {
	launchProtocol: LaunchProtocol;
	/** Launcher: signs, pays rent and is the fee share deployer. */
	wallet: PublicKey;
	token: LaunchTokenParams;
	/** Image file, sent as multipart. Give exactly one of `image`, `token.imageUrl` and `token.metadataUri`. */
	image?: ImageInput;
	/** 1 to 100 entries; `bps` must sum to 10000. */
	feeClaimers: LaunchFeeClaimerParam[];
	/** Defaults to SOL. Non-SOL quotes are Meteora only. */
	quoteMint?: PublicKey;
	/** Initial buy in raw units of the quote mint. */
	initialBuyAmount?: bigint | string;
	/** Launch mode id from `getLaunchOptions`; Meteora only. */
	mode?: string;
	partner?: { refCode: string } | { wallet: PublicKey };
	/** Wallet allowed to change the fee claimers later. */
	manager?: PublicKey;
	/** Meteora with SOL only; `bps` must sum to 10000. */
	dividendProfile?: Array<{ mint: PublicKey; bps: number }>;
	tip?: { wallet: PublicKey; lamports: number };
	/** Only to resume a launch: the `tokenMint` from an earlier failed call's error data. */
	tokenMint?: PublicKey;
}

/** One launch transaction: a partially signed version 1 transaction, base64 encoded. */
export interface LaunchTransactionStage {
	/** `<kind>:<position>`, e.g. `launch:0`. */
	id: string;
	kind: 'config' | 'launch';
	/** Ids that must confirm before this transaction is sent. */
	dependsOn: string[];
	format: 'v1';
	encoding: 'base64';
	transaction: string;
	/** Hex SHA-256 of the message bytes. */
	messageSha256: string;
	/** Signers whose signatures are still missing (the launcher). */
	requiredSigners: string[];
	lifetime: { blockhash: string; lastValidBlockHeight: string };
}

export interface LaunchResolvedClaimer {
	wallet: string;
	bps: number;
	platform?: LaunchClaimerPlatform | LaunchPayoutPlatform;
	username?: string;
}

export interface LaunchResponse {
	contractVersion: 1;
	launch: {
		tokenMint: string;
		launchProtocol: LaunchProtocol;
		quoteMint: string;
		metadataUri: string;
		status: 'PRE_LAUNCH';
	};
	feeShare: {
		config: string;
		manager: string | null;
		claimers: LaunchResolvedClaimer[];
	};
	transactions: LaunchTransactionStage[];
}

export type LaunchErrorCode =
	| 'invalid_request'
	| 'claimer_not_found'
	| 'duplicate_claimer'
	| 'partner_not_found'
	| 'image_invalid'
	| 'metadata_invalid'
	| 'unsupported_option'
	| 'payout_refused'
	| 'simulation_failed'
	| 'unauthorized'
	| 'launch_not_found'
	| 'launch_conflict'
	| 'pending_reconciliation'
	| 'claimer_lookup_unavailable'
	| 'mint_unavailable'
	| 'rpc_unavailable'
	| 'raydium_tier_changed';

/** Body of a failed `POST /launch`, available as `ApiError.data`. */
export interface LaunchErrorResponse {
	success: false;
	response: string;
	errorCode?: LaunchErrorCode;
	/** Present when the failure came after a mint was claimed; pass it back as `tokenMint` to resume. */
	tokenMint?: string;
}
