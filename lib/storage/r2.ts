import {
    DeleteObjectCommand,
    GetObjectCommand,
    HeadObjectCommand,
    PutObjectCommand,
    S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/** Cloudflare R2 via son API compatible S3. Bucket privé : on ne sert que des URLs signées. */
export function isR2Configured() {
    return Boolean(
        process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_BUCKET
    );
}

let client: S3Client | null = null;

function getClient() {
    if (!isR2Configured()) throw new Error("File storage (Cloudflare R2) is not configured");
    client ??= new S3Client({
        region: "auto",
        endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
        credentials: {
            accessKeyId: process.env.R2_ACCESS_KEY_ID!,
            secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
        },
        // Sans ça le SDK ajoute des en-têtes de checksum que R2 refuse sur les URLs présignées.
        requestChecksumCalculation: "WHEN_REQUIRED",
        responseChecksumValidation: "WHEN_REQUIRED",
    });
    return client;
}

const bucket = () => process.env.R2_BUCKET!;

/** URL présignée pour que le navigateur envoie le fichier directement dans R2. */
/** Traduit une erreur R2/S3 en message exploitable par l'utilisateur. */
export function describeStorageError(error: unknown) {
    const e = error as { name?: string; $metadata?: { httpStatusCode?: number } };
    const status = e?.$metadata?.httpStatusCode;
    if (e?.name === "AccessDenied" || status === 403) {
        return "File storage refused the request: the R2 API token needs Object Read & Write permission on this bucket.";
    }
    if (e?.name === "NoSuchBucket") return "File storage bucket not found: check R2_BUCKET (and the jurisdiction of the bucket).";
    if (e?.name === "InvalidAccessKeyId" || e?.name === "SignatureDoesNotMatch") {
        return "File storage credentials are invalid: check R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY.";
    }
    return "File storage is unavailable. Check the R2 configuration.";
}

export function createUploadUrl(key: string, contentType: string, expiresIn = 600) {
    return getSignedUrl(getClient(), new PutObjectCommand({ Bucket: bucket(), Key: key, ContentType: contentType }), { expiresIn });
}

/** URL présignée de lecture ; le type et l'affichage (inline / téléchargement) sont imposés. */
export function createDownloadUrl(key: string, opts: { contentType: string; filename: string; inline: boolean }, expiresIn = 600) {
    const disposition = `${opts.inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(opts.filename)}`;
    return getSignedUrl(
        getClient(),
        new GetObjectCommand({
            Bucket: bucket(),
            Key: key,
            ResponseContentType: opts.contentType,
            ResponseContentDisposition: disposition,
        }),
        { expiresIn }
    );
}

export async function putObject(key: string, body: Uint8Array, contentType: string) {
    await getClient().send(new PutObjectCommand({ Bucket: bucket(), Key: key, Body: body, ContentType: contentType }));
}

export async function getObjectBytes(key: string): Promise<Uint8Array> {
    const res = await getClient().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
    if (!res.Body) throw new Error("Empty object");
    return res.Body.transformToByteArray();
}

/** Taille réelle de l'objet, ou null s'il n'existe pas. */
export async function headObjectSize(key: string): Promise<number | null> {
    try {
        const res = await getClient().send(new HeadObjectCommand({ Bucket: bucket(), Key: key }));
        return res.ContentLength ?? null;
    } catch (error) {
        // Seul « introuvable » veut dire que le fichier n'est pas arrivé ; le reste (403…) remonte.
        if ((error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode === 404) return null;
        throw error;
    }
}

export async function deleteObject(key: string) {
    await getClient().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
}
