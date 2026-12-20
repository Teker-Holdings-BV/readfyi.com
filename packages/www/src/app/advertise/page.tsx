import Stats, { type StatItem } from "../components/Stats/Stats";
import TimezoneMap from "../components/TimezoneMap/TimezoneMap";

const AUDIENCE_STATS: StatItem[] = [
  { label: "Open rate", value: 35.76, decimals: 2, suffix: "%" },
  { label: "CTR", value: 4.07, decimals: 2, suffix: "%" },
];

export default function AdvertisePage() {
  return (
    <>
      <h1>Advertise</h1>
      <p>
        Please send an email to newsletter@marketer.readfyi.com if you&apos;re
        interested in sponsoring one of our newsletters.
      </p>
      <h2>A truly global audience</h2>
      <TimezoneMap />
      <Stats items={AUDIENCE_STATS} />
    </>
  );
}
