import { editionSocialImage } from "../lib/social-image";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Edition — Trade your worldview";

export default function Image() {
  return editionSocialImage();
}
