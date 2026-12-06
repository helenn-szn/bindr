const niches = [
  { sellers: ["insight"], topic: /\b(?:crypto\w*|bitcoin|depin|web3|blockchain\w*|defi|ethereum|stablecoins?)\b/i },
  { sellers: ["oracle", "nova", "ledger", "relay", "cedar"], topic: /\b(?:financ\w*|fintech|payments?|banks?|banking|lend\w*|loans?|insur\w*|invest\w*|remittanc\w*|credit|cash flow|invoice\w*|accounting|treasury)\b/i },
  { sellers: ["nexus"], topic: /\b(?:ai|artificial intelligence|machine learning|software|saas|developer tools|cloud computing|apis?|llms?)\b/i },
  { sellers: ["atlas"], topic: /\b(?:consumer goods|retail|foods?|restaurants?|cafes?|coffee|fashion|beauty|grocery|groceries|e-commerce)\b/i },
  { sellers: ["freelance"], topic: /\b(?:chemistry|chemical\w*|pharmac\w*|fertili[sz]ers?|polymers?|petrochemical\w*|biochem\w*|drug discovery)\b/i },
];

const generic = new Set(["market", "markets", "research", "analysis", "analytics", "data", "agent", "general", "generalist", "services", "business", "and", "with", "for"]);

/** Return the eligible specialists for a recognized research niche, or null for an open brief. */
export function researchSpecialists(task: string, providers: { name: string; specialization: string }[]): Set<string> | null {
  const matched = niches.find(({ topic }) => topic.test(task));
  const words = new Set(task.toLowerCase().match(/[a-z0-9]+/g) ?? []);
  const specialists = providers.filter(({ name, specialization }) => {
    const label = name.split(".")[0].toLowerCase();
    if (matched && (label === "scout" || niches.some(({ sellers }) => sellers.includes(label)))) return matched.sellers.includes(label);
    return (specialization.toLowerCase().match(/[a-z0-9]+/g) ?? [])
      .some((term) => term.length >= 5 && !generic.has(term) && words.has(term));
  });
  return matched || specialists.length ? new Set(specialists.map(({ name }) => name)) : null;
}
