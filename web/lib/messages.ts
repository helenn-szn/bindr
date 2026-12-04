// The exact texts a person's wallet signs. Shared by the browser (to sign) and the server (to verify).
export const createAgentMessage = (a: { label: string; role: string; owner: string; issuedAt: number }, parent: string) =>
  `Bindr: create agent ${a.label}.${parent}\nRole: ${a.role}\nOwner: ${a.owner}\nIssued: ${a.issuedAt}`;
export const roomMessage = (buyer: string, owner: string, issuedAt: number) => `Bindr: open a Room with ${buyer}\nOwner: ${owner}\nIssued: ${issuedAt}`;
