import { TopBar } from "@/components/TopBar";
import { NewRoomForm } from "@/components/NewRoomForm";

export default function NewRoom() {
  return (
    <>
      <TopBar crumbs={["My Rooms"]} title="New Room" />
      <div className="page narrow">
        <NewRoomForm />
      </div>
    </>
  );
}
