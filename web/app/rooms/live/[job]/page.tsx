import { TopBar } from "@/components/TopBar";
import { LiveRoom } from "@/components/LiveRoom";

export default async function Live({ params }: { params: Promise<{ job: string }> }) {
  const { job } = await params;
  return (
    <>
      <TopBar crumbs={["My Rooms"]} title="Room" />
      <div className="page">
        <LiveRoom id={job} />
      </div>
    </>
  );
}
