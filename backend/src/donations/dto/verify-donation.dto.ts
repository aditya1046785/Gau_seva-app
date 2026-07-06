export class VerifyDonationDto {
  razorpayOrderId!: string;
  razorpayPaymentId!: string;
  razorpaySignature!: string;
  sponsorshipDetails?: {
    cowId: string;
    plan: string;
  };
}
