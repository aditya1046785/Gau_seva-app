export class CreateCowDto {
  name!: string;
  age!: number;
  gender!: string;
  breed!: string;
  weightKg?: number;
  healthStatus?: string;
  rescueDate!: string; // ISO date
  rescueLocation!: string;
  currentLocation!: string;
  description?: string;
  photoUrls?: string[];
  sponsorshipPlans?: { plan: string; priceInPaise: number }[];
}
