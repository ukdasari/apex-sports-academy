// Free-to-use photos from Unsplash (same as the website). Swap these for the academy's own photos when available.
const U = (id: string, w = 1200) => `https://images.unsplash.com/photo-${id}?w=${w}&q=70&auto=format&fit=crop`;
export const PHOTOS = {
  hero: U('1626224583764-f87db24ac4ea', 1400),
  badminton: U('1722087642932-9b070e9a066e', 800),
  pickleball: U('1756477558468-b3e485757470', 800),
  tabletennis: U('1659303388076-de1535159d6c', 800),
  juniors: U('1793312523882-973cb2b10026', 1200),
};
