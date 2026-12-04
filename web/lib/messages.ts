// The exact texts a person's wallet signs. Shared by the browser (to sign) and the server (to verify).
export const roomMessage = (buyer: string, owner: string, issuedAt: number) => `Bindr: open a Room with ${buyer}\nOwner: ${owner}\nIssued: ${issuedAt}`;
