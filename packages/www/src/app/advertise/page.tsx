import AudienceStats from "../components/Stats/AudienceStats";
import TimezoneMap from "../components/TimezoneMap/TimezoneMap";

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
      <AudienceStats />
    </>
  );
}
