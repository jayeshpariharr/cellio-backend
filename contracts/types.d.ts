export type Role =
  | 'platform_admin' | 'owner' | 'store_manager' | 'workshop_manager'
  | 'sales_executive' | 'cashier' | 'inventory_manager' | 'technician'
  | 'senior_technician' | 'receptionist' | 'accountant' | 'marketing_manager'
  | 'brand_promoter' | 'custom_employee' | 'consumer';

export type Capability =
  | 'sell_new' | 'sell_used' | 'sell_accessories' | 'buy_used_c2b'
  | 'accept_exchanges' | 'repair_services' | 'device_inspections'
  | 'source_spare_parts' | 'buy_wholesale' | 'sell_wholesale'
  | 'build_custom_pcs' | 'multi_branch' | 'partner_outlet';

export type StockState =
  | 'available' | 'reserved' | 'sold' | 'display' | 'in_transit'
  | 'damaged' | 'under_repair' | 'returned' | 'quarantined';

export interface PriceSlab {
  minQty: number;
  maxQty: number | null;
  unitPricePaise: number;
}

export interface PublicB2CListing {
  id: string;
  businessId: string;
  sellerDisplayLabel: string;
  productId: string;
  title: string;
  brand: string;
  variantLabel: string;
  conditionGrade: 'New' | 'Pristine' | 'Excellent' | 'Everyday';
  publicPricePaise: number;
  availableQty: number;
  localityId: string;
  moderationStatus: 'pending' | 'approved' | 'paused' | 'rejected' | 'unavailable';
}

export interface ApiResponse<T> {
  ok: boolean;
  data?: T;
  error?: string;
}
