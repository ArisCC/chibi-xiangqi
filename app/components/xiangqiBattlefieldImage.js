export const BATTLEFIELD_IMAGE_SRC = "/reviews/generated/battlefield-board-v1.png";

export function createBattlefieldImageCache({ createImage = () => new Image() } = {}) {
  let image = null;

  return Object.freeze({
    get() {
      if (image) return image;
      image = createImage();
      image.src = BATTLEFIELD_IMAGE_SRC;
      return image;
    },
  });
}

export const xiangqiBattlefieldImageCache = createBattlefieldImageCache();
