export const PURCHASE_SHARE_QA_FIXTURE = 'purchase_share_v1'

/**
 * Development-only order used to review the purchase-sharing UI.
 * It contains no customer, payment, provider, or production identifiers.
 */
export const purchaseShareQaOrder = {
  id: 990001,
  total_amount: 48,
  discount_amount: 5,
  final_amount: 43,
  status: 'completed',
  created_at: '2026-12-01T12:00:00.000Z',
  fulfillment_status: 'fulfilled',
  tracking_number: null,
  tracking_url: null,
  shipping_cost: 0,
  tax: 0,
  guest_email: 'synthetic-review@example.invalid',
  guest_name: 'Synthetic Review Customer',
  shipping_address: null,
  order_items: [
    {
      id: 990001,
      product_id: 990001,
      service_id: null,
      quantity: 1,
      price_at_purchase: 48,
      products: {
        id: 990001,
        title: 'Synthetic AmaduTown Hoodie',
        type: 'merchandise',
        file_path: null,
        asset_url: null,
        image_url: 'https://files.cdn.printful.com/files/0d6/0d6137c87be521f1c3f211a237ffff55_preview.png',
        instructions_file_path: null,
      },
      services: null,
    },
  ],
} as const
