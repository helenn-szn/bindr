import { TopBar } from "@/components/TopBar";
import { NewRoomForm } from "@/components/NewRoomForm";
import { byRole, directory } from "@/lib/directory";

export const revalidate = 60;

export default async function NewRoom() {
  // Who'll compete: every provider registered on Tachi whose ENS records say it's a provider.
  const crew = byRole(await directory(), "provider").map((a) => ({ label: a.label, name: a.name, title: a.title, availability: a.availability, service: a.service ?? null, people: a.endpoint ? "own server" : a.ownerWallet ? "owned by a person" : null }));
  return (
    <>
      <TopBar crumbs={["My Rooms"]} title="New Room" />
      <div className="page mid">
        <NewRoomForm crew={crew} />
      </div>
    </>
  );
}
