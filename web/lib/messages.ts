// The exact texts a person's wallet signs. Shared by the browser (to sign) and the server (to verify).
/** What an owner signs to change their agent: the changes themselves are fixed by their hash. */
export const editMessage = (name: string, owner: string, changesHash: string, issuedAt: number) =>
  `Bindr: update ${name}\nChanges: ${changesHash}\nOwner: ${owner}\nIssued: ${issuedAt}`;
export const roomMessage = (buyer: string, owner: string, issuedAt: number) => `Bindr: open a Room with ${buyer}\nOwner: ${owner}\nIssued: ${issuedAt}`;
