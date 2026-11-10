import { scanPhotoApi } from '#lib/server/api/scan.ts';
import { scanService } from '#lib/server/scan/instance.ts';
import type { RequestHandler } from './$types';

/** One photo of the card scan (spec fase 10 parte H §2): multipart `photo`, a JPEG. */
export const POST: RequestHandler = (event) => scanPhotoApi(event, scanService());
