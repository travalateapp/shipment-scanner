-- Swiggy's "unit cost" is the amount of the whole line. A hundredth of it was saved as the price of a piece.
UPDATE po_lines SET price = ROUND(price * 100.0 / qty, 2) WHERE portal = 'Swiggy' AND price IS NOT NULL AND qty > 0;
