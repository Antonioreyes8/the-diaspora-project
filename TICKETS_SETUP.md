# Ticket Payments Setup

New purchases use the standalone ticketing service at `/ticketing`. Legacy
`/tickets` links redirect there. See the [ticketing service README](../diaspora-ticketing/README.md)
for configuration, database migrations, and recovery procedures.

The existing Stripe endpoint `/api/tickets/webhook` still verifies and forwards
new checkout and refund events to the ticketing service. Legacy checkout
fulfillment is retired. Deploy this version and verify the historical archive
before applying the main-site legacy ticket table removal migration.

The main-site ticket-order dashboard uses authenticated proxy routes under
`/api/admin/ticketing`. It also reads event names and dates from the main
database. Do not remove these routes or the `projects` table.
