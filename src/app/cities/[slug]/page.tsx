import {
  Landing,
  landingMetadata,
  type LandingProps,
} from "@/components/catalog/landing";
export const dynamic = "force-dynamic";
export const generateMetadata = (props: LandingProps) =>
  landingMetadata("city", props);
export default function City(props: LandingProps) {
  return <Landing kind="city" props={props} />;
}
