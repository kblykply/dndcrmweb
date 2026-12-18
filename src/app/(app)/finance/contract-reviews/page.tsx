import { TrackingSessionBoundary } from '../payment-tracking/_components/TrackingShell';
import ContractReviews from './ContractReviews';

export default function ContractReviewsPage() {
  return <TrackingSessionBoundary><ContractReviews/></TrackingSessionBoundary>;
}
