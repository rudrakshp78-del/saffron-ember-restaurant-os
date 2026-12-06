-- ============================================================================
-- Migration 004: Convert Menu, Customizations, Ingredients & Recipes to
-- 100% Pure Vegetarian (Eggless) Only
-- Safe & idempotent: preserves deterministic UUIDs so historical orders remain valid.
-- ============================================================================

DO $$
DECLARE
  v_rest_id UUID := '11111111-1111-4111-8111-111111111111';
  v_st_main UUID := '22222222-2222-4222-8222-222222222201';
  v_st_tandoor UUID := '22222222-2222-4222-8222-222222222202';
  v_st_des UUID := '22222222-2222-4222-8222-222222222204';

  v_cat_starters UUID := '33333333-3333-4333-8333-333333333301';
  v_cat_main UUID := '33333333-3333-4333-8333-333333333302';
  v_cat_indian UUID := '33333333-3333-4333-8333-333333333303';
  v_cat_pizza UUID := '33333333-3333-4333-8333-333333333306';
  v_cat_burgers UUID := '33333333-3333-4333-8333-333333333307';
  v_cat_des UUID := '33333333-3333-4333-8333-333333333309';
  v_cat_offers UUID := '33333333-3333-4333-8333-333333333310';

  v_ing_paneer UUID := '55555555-5555-4555-8555-555555555501';
  v_ing_mushrooms UUID := '55555555-5555-4555-8555-555555555502';
BEGIN
  -- 1. Convert the 7 non-veg / egg seeded items into Pure Veg signature dishes
  INSERT INTO public.menu_items (
    id, restaurant_id, category_id, kitchen_station_id, name, description,
    price_paise, dietary_type, prep_time_minutes, gst_rate_bps, image_url,
    allergens, ingredients_summary, spice_level, is_popular, is_available
  )
  VALUES
    ('44444444-4444-4444-8444-444444444402', v_rest_id, v_cat_starters, v_st_tandoor, 'Tandoori Stuffed Mushroom Tikka',
     'Juicy button mushrooms stuffed with spiced paneer & herbs, glazed in saffron yogurt over charcoal.',
     31000, 'veg', 15, 500, 'https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Tree Nuts'], 'Button mushrooms, cottage cheese, hung curd, cashew paste, cardamom', 'Mild', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444403', v_rest_id, v_cat_indian, v_st_main, 'Paneer Makhani Royale',
     'Charcoal-grilled malai paneer cubes simmered in velvety San Marzano tomato, cashew, and fenugreek makhani gravy.',
     39000, 'veg', 18, 500, 'https://images.unsplash.com/photo-1546833999-b9f581a1996d?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Tree Nuts'], 'Charred paneer, tomato puree, cultured white butter, cashews, kasuri methi', 'Mild', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444406', v_rest_id, v_cat_main, v_st_main, 'Charred Tofu & Saffron Quinoa Bowl',
     'Herb-marinated crispy tofu over saffron quinoa, charred broccolini, roasted peppers, and citrus emulsion.',
     42000, 'veg', 18, 500, 'https://images.unsplash.com/photo-1476124369491-e7addf5db371?auto=format&fit=crop&w=800&q=80',
     ARRAY['Soy'], 'Organic tofu, saffron quinoa, broccolini, bell peppers, lemon herb olive oil', 'Mild', FALSE, TRUE),

    ('44444444-4444-4444-8444-444444444412', v_rest_id, v_cat_pizza, v_st_main, 'Wood-Fired Truffle Funghi & Hot Honey Pizza',
     'Wood-fired sourdough layered with mozzarella, roasted wild mushrooms, caramelized onions, and wildflower chilli honey.',
     49000, 'veg', 16, 500, 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=800&q=80',
     ARRAY['Gluten', 'Dairy'], 'Sourdough, mozzarella, cremini & shiitake mushrooms, caramelized onions, chilli honey', 'Medium', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444413', v_rest_id, v_cat_burgers, v_st_main, 'Double Smash Crispy Veg Brioche Burger',
     'Two seared spiced garden & chickpea-herb patties, aged cheddar, caramelized onions, and eggless burger sauce.',
     35000, 'veg', 14, 500, 'https://images.unsplash.com/photo-1550547660-d9450f859349?auto=format&fit=crop&w=800&q=80',
     ARRAY['Gluten', 'Dairy'], 'Eggless brioche bun, crispy veggie patties, aged cheddar, pickles, roasted garlic dip', 'Medium', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444418', v_rest_id, v_cat_des, v_st_des, 'Eggless Belgian Dark Chocolate Lava Cake',
     'Warm 100% eggless 70% dark chocolate fondant with a molten ganache center and Madagascar vanilla bean gelato.',
     31000, 'veg', 12, 500, 'https://images.unsplash.com/photo-1624353365286-3f8d62daad51?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Gluten'], '100% eggless 70% Belgian dark chocolate, cultured butter, vanilla bean gelato', 'None', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444420', v_rest_id, v_cat_offers, v_st_tandoor, 'Seasonal Kashmiri Morel (Gucchi) Pulao',
     'Limited weekend wild-harvested Himalayan morel mushroom pulao — currently sold out for this service.',
     95000, 'veg', 25, 500, 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Tree Nuts'], 'Himalayan gucchi mushrooms, aged basmati, saffron, pistachios', 'None', FALSE, FALSE)
  ON CONFLICT (id) DO UPDATE SET
    category_id = EXCLUDED.category_id,
    kitchen_station_id = EXCLUDED.kitchen_station_id,
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    price_paise = EXCLUDED.price_paise,
    dietary_type = EXCLUDED.dietary_type,
    prep_time_minutes = EXCLUDED.prep_time_minutes,
    gst_rate_bps = EXCLUDED.gst_rate_bps,
    image_url = EXCLUDED.image_url,
    allergens = EXCLUDED.allergens,
    ingredients_summary = EXCLUDED.ingredients_summary,
    spice_level = EXCLUDED.spice_level,
    is_popular = EXCLUDED.is_popular,
    is_available = EXCLUDED.is_available;

  -- 2. Archive any custom non-veg / egg rows added manually outside the seed
  UPDATE public.menu_items
  SET is_available = FALSE
  WHERE restaurant_id = v_rest_id
    AND dietary_type IN ('non_veg', 'egg');

  -- 3. Convert chicken inventory ingredient into pure vegetarian mushrooms and update recipe
  UPDATE public.ingredients
  SET name = 'Button & Wild Mushrooms',
      unit = 'kg',
      current_stock = 24.000,
      min_threshold = 5.000,
      cost_per_unit_paise = 34000
  WHERE id = v_ing_mushrooms;

  DELETE FROM public.recipes
  WHERE menu_item_id = '44444444-4444-4444-8444-444444444403'
    AND ingredient_id = v_ing_mushrooms;

  INSERT INTO public.recipes (menu_item_id, ingredient_id, quantity_required)
  VALUES ('44444444-4444-4444-8444-444444444403', v_ing_paneer, 0.240)
  ON CONFLICT (menu_item_id, ingredient_id) DO NOTHING;
END;
$$;
