import { editionSnapshot } from "../../../lib/edition-server";
import { editionSocialImage } from "../../../lib/social-image";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Edition publication cover";

export default async function Image({ params }) {
  const { id } = await params;
  const { edition, status } = await editionSnapshot(id);
  return status === 404
    ? new Response(null, { status })
    : editionSocialImage(edition);
}
