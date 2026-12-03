import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { MyRooms } from "@/components/MyRooms";

export default function Home() {
  return (
    <>
      <TopBar title="My Rooms">
        <Link href="/rooms/new" className="btn small only-mobile-flex">
          New Room
        </Link>
      </TopBar>
      <div className="page narrow">
        <MyRooms />
      </div>
    </>
  );
}
