import {
  Landing,
  landingMetadata,
  type LandingProps,
} from "@/components/catalog/landing";
export const dynamic = "force-dynamic";
export const generateMetadata = (props: LandingProps) =>
  landingMetadata("subject", props);
export default function Subject(props: LandingProps) {
  return <Landing kind="subject" props={props} />;
}
