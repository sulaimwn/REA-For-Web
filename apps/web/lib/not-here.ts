/** What to say when a part of the page isn't there. `does`: what that part is for. */
export const notHere = (does: string): string => (navigator.onLine ? `The part of this page that ${does} didn’t load. The site may have been updated since you opened it: save this map, then reload the page.`
  : `You’re offline, and the part of this page that ${does} hadn’t arrived yet. Connect once, and try again.`);
