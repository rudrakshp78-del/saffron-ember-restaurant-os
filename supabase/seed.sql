-- ============================================================================
-- Seed Data: Saffron & Ember Kitchen (100% Pure Vegetarian)
-- Includes 10 categories, 4 kitchen stations, 10 tables, 20 pure veg
-- dishes with customizations, ingredients & recipe links.
-- Safe to run repeatedly (idempotent deterministic UUIDs).
-- ============================================================================

DO $$
DECLARE
  v_rest_id UUID := '11111111-1111-4111-8111-111111111111';

  -- Kitchen Stations
  v_st_main UUID := '22222222-2222-4222-8222-222222222201';
  v_st_tandoor UUID := '22222222-2222-4222-8222-222222222202';
  v_st_bev UUID := '22222222-2222-4222-8222-222222222203';
  v_st_des UUID := '22222222-2222-4222-8222-222222222204';

  -- Categories (All 10 required categories)
  v_cat_starters UUID := '33333333-3333-4333-8333-333333333301';
  v_cat_main UUID := '33333333-3333-4333-8333-333333333302';
  v_cat_indian UUID := '33333333-3333-4333-8333-333333333303';
  v_cat_chinese UUID := '33333333-3333-4333-8333-333333333304';
  v_cat_italian UUID := '33333333-3333-4333-8333-333333333305';
  v_cat_pizza UUID := '33333333-3333-4333-8333-333333333306';
  v_cat_burgers UUID := '33333333-3333-4333-8333-333333333307';
  v_cat_bev UUID := '33333333-3333-4333-8333-333333333308';
  v_cat_des UUID := '33333333-3333-4333-8333-333333333309';
  v_cat_offers UUID := '33333333-3333-4333-8333-333333333310';

  -- Sample Dishes for customizations & recipes
  v_item_paneer_tikka UUID := '44444444-4444-4444-8444-444444444401';
  v_item_paneer_makhani UUID := '44444444-4444-4444-8444-444444444403';
  v_item_dal_makhani UUID := '44444444-4444-4444-8444-444444444404';
  v_item_garlic_naan UUID := '44444444-4444-4444-8444-444444444405';
  v_item_margherita UUID := '44444444-4444-4444-8444-444444444411';
  v_item_veg_burger UUID := '44444444-4444-4444-8444-444444444413';
  v_item_mango_lassi UUID := '44444444-4444-4444-8444-444444444415';

  -- Ingredients
  v_ing_paneer UUID := '55555555-5555-4555-8555-555555555501';
  v_ing_mushrooms UUID := '55555555-5555-4555-8555-555555555502';
  v_ing_flour UUID := '55555555-5555-4555-8555-555555555503';
  v_ing_mozzarella UUID := '55555555-5555-4555-8555-555555555504';
  v_ing_mango UUID := '55555555-5555-4555-8555-555555555505';
  v_ing_butter UUID := '55555555-5555-4555-8555-555555555506';

  i INTEGER;
BEGIN
  -- 1. Restaurant
  INSERT INTO public.restaurants (id, name, slug, logo_url, address, phone, email, gstin, currency_code, currency_symbol)
  VALUES (
    v_rest_id,
    'Saffron & Ember Kitchen',
    'saffron-ember',
    'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=240&q=80',
    '42 Residency Road, Ashok Nagar, Bengaluru 560025',
    '+91 80 4123 8900',
    'desk@saffronember.in',
    '29AABCS1429B1Z5',
    'INR',
    '₹'
  )
  ON CONFLICT (id) DO NOTHING;

  -- 2. Restaurant Settings (Business & tax details verified by default for immediate testing, editable in Owner Settings)
  INSERT INTO public.restaurant_settings (
    restaurant_id, default_gst_bps, service_charge_bps, order_policy,
    require_qr_token, auto_sync_inventory, business_details_verified, tax_configured, session_ttl_minutes
  )
  VALUES (v_rest_id, 500, 0, 'RUNNING_TAB', FALSE, TRUE, TRUE, TRUE, 240)
  ON CONFLICT (restaurant_id) DO NOTHING;

  -- 3. Kitchen Stations
  INSERT INTO public.kitchen_stations (id, restaurant_id, name, slug, display_order)
  VALUES
    (v_st_main, v_rest_id, 'Main Kitchen', 'main-kitchen', 1),
    (v_st_tandoor, v_rest_id, 'Tandoor', 'tandoor', 2),
    (v_st_bev, v_rest_id, 'Beverages', 'beverages', 3),
    (v_st_des, v_rest_id, 'Desserts', 'desserts', 4)
  ON CONFLICT (id) DO NOTHING;

  -- 4. Tables 01 to 10
  FOR i IN 1..10 LOOP
    INSERT INTO public.restaurant_tables (restaurant_id, table_code, table_number, capacity, zone)
    VALUES (
      v_rest_id,
      'TABLE_' || LPAD(i::TEXT, 2, '0'),
      LPAD(i::TEXT, 2, '0'),
      CASE WHEN i <= 4 THEN 2 WHEN i <= 8 THEN 4 ELSE 6 END,
      CASE WHEN i <= 6 THEN 'Indoor Dining' ELSE 'Courtyard Patio' END
    )
    ON CONFLICT (restaurant_id, table_code) DO NOTHING;
  END LOOP;

  -- 5. Categories
  INSERT INTO public.categories (id, restaurant_id, name, slug, description, sort_order)
  VALUES
    (v_cat_starters, v_rest_id, 'Starters', 'starters', 'Crisp small plates & tandoori bites', 1),
    (v_cat_main, v_rest_id, 'Main Course', 'main-course', 'Hearty signature entrees & bowls', 2),
    (v_cat_indian, v_rest_id, 'Indian Food', 'indian-food', 'Slow-simmered curries, biryanis & breads', 3),
    (v_cat_chinese, v_rest_id, 'Chinese Food', 'chinese-food', 'Wok-tossed Indo-Asian specialties', 4),
    (v_cat_italian, v_rest_id, 'Italian Food', 'italian-food', 'Handmade pastas & rustic risottos', 5),
    (v_cat_pizza, v_rest_id, 'Pizza', 'pizza', 'Wood-fired sourdough artisanal pizzas', 6),
    (v_cat_burgers, v_rest_id, 'Burgers', 'burgers', 'Brioche-bun gourmet smash burgers', 7),
    (v_cat_bev, v_rest_id, 'Beverages', 'beverages', 'Craft coolers, lassi & freshly brewed coffee', 8),
    (v_cat_des, v_rest_id, 'Desserts', 'desserts', 'House-crafted sweet finales', 9),
    (v_cat_offers, v_rest_id, 'Special Offers', 'special-offers', 'Chef tasting combos & value platters', 10)
  ON CONFLICT (id) DO NOTHING;

  -- 6. Menu Items (Prices in paise: 29900 = ₹299.00)
  INSERT INTO public.menu_items (
    id, restaurant_id, category_id, kitchen_station_id, name, description,
    price_paise, dietary_type, prep_time_minutes, gst_rate_bps, image_url,
    allergens, ingredients_summary, spice_level, is_popular, is_available
  )
  VALUES
    -- Starters
    (v_item_paneer_tikka, v_rest_id, v_cat_starters, v_st_tandoor, 'Charred Paneer Tikka',
     'Cottage cheese marinated in hung curd, Kashmiri chilli, and carom seeds, blistered over charcoal.',
     32000, 'veg', 14, 500, 'https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy'], 'Cottage cheese, yogurt, bell peppers, red onion, Kashmiri chilli', 'Medium', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444402', v_rest_id, v_cat_starters, v_st_tandoor, 'Tandoori Stuffed Mushroom Tikka',
     'Juicy button mushrooms stuffed with spiced paneer & herbs, glazed in saffron yogurt over charcoal.',
     31000, 'veg', 15, 500, 'https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Tree Nuts'], 'Button mushrooms, cottage cheese, hung curd, cashew paste, cardamom', 'Mild', TRUE, TRUE),

    -- Indian Food & Main Course
    (v_item_paneer_makhani, v_rest_id, v_cat_indian, v_st_main, 'Paneer Makhani Royale',
     'Charcoal-grilled malai paneer cubes simmered in velvety San Marzano tomato, cashew, and fenugreek makhani gravy.',
     39000, 'veg', 18, 500, 'https://images.unsplash.com/photo-1546833999-b9f581a1996d?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Tree Nuts'], 'Charred paneer, tomato puree, cultured white butter, cashews, kasuri methi', 'Mild', TRUE, TRUE),

    (v_item_dal_makhani, v_rest_id, v_cat_indian, v_st_main, '24-Hour Dal Makhani',
     'Whole black urad lentils slow-simmered overnight with white butter and cream.',
     34000, 'veg', 12, 500, 'https://images.unsplash.com/photo-1546833999-b9f581a1996d?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy'], 'Black urad dal, ginger juliennes, tomato, butter, cream', 'Mild', TRUE, TRUE),

    (v_item_garlic_naan, v_rest_id, v_cat_indian, v_st_tandoor, 'Burnt Garlic Butter Naan',
     'Fluffy tandoor-baked flatbread brushed with roasted garlic and salted butter.',
     9500, 'veg', 6, 500, 'https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=800&q=80',
     ARRAY['Gluten', 'Dairy'], 'Refined wheat flour, yeast, roasted garlic, butter', 'None', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444406', v_rest_id, v_cat_main, v_st_main, 'Charred Tofu & Saffron Quinoa Bowl',
     'Herb-marinated crispy tofu over saffron quinoa, charred broccolini, roasted peppers, and citrus emulsion.',
     42000, 'veg', 18, 500, 'https://images.unsplash.com/photo-1476124369491-e7addf5db371?auto=format&fit=crop&w=800&q=80',
     ARRAY['Soy'], 'Organic tofu, saffron quinoa, broccolini, bell peppers, lemon herb olive oil', 'Mild', FALSE, TRUE),

    ('44444444-4444-4444-8444-444444444407', v_rest_id, v_cat_main, v_st_main, 'Subz Dum Biryani',
     'Fragrant aged basmati rice layered with seasonal vegetables, saffron milk, and mint.',
     36000, 'veg', 18, 500, 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Tree Nuts'], 'Basmati rice, saffron, seasonal vegetables, rose water, fried onions', 'Medium', TRUE, TRUE),

    -- Chinese Food
    ('44444444-4444-4444-8444-444444444408', v_rest_id, v_cat_chinese, v_st_main, 'Crispy Chilli Lotus Stem',
     'Honey-glazed lotus root tossed with spring onions, roasted sesame, and dried chillies.',
     29000, 'veg', 12, 500, 'https://images.unsplash.com/photo-1585032226651-759b368d7246?auto=format&fit=crop&w=800&q=80',
     ARRAY['Soy', 'Sesame', 'Gluten'], 'Lotus stem, chilli paste, honey, sesame seeds, scallions', 'Spicy', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444409', v_rest_id, v_cat_chinese, v_st_main, 'Wok-Tossed Schezwan Hakka Noodles',
     'Hand-pulled noodles flash-seared with bell peppers, shiitake mushrooms, and house chilli oil.',
     28000, 'veg', 12, 500, 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=800&q=80',
     ARRAY['Gluten', 'Soy'], 'Wheat noodles, shiitake, cabbage, bell pepper, Schezwan peppercorn', 'Spicy', FALSE, TRUE),

    -- Italian Food
    ('44444444-4444-4444-8444-444444444410', v_rest_id, v_cat_italian, v_st_main, 'Truffle Wild Mushroom Risotto',
     'Carnaroli rice simmered in porcini broth, finished with aged parmesan and black truffle oil.',
     46000, 'veg', 18, 500, 'https://images.unsplash.com/photo-1476124369491-e7addf5db371?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy'], 'Carnaroli rice, porcini & button mushrooms, parmesan, truffle oil', 'None', TRUE, TRUE),

    -- Pizza
    (v_item_margherita, v_rest_id, v_cat_pizza, v_st_main, 'Neapolitan Burrata Margherita',
     '48-hour fermented sourdough crust topped with crushed San Marzano tomatoes, basil, and fresh burrata.',
     45000, 'veg', 15, 500, 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=800&q=80',
     ARRAY['Gluten', 'Dairy'], 'Sourdough, tomato passata, fresh burrata, sweet basil, olive oil', 'None', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444412', v_rest_id, v_cat_pizza, v_st_main, 'Wood-Fired Truffle Funghi & Hot Honey Pizza',
     'Wood-fired sourdough layered with mozzarella, roasted wild mushrooms, caramelized onions, and wildflower chilli honey.',
     49000, 'veg', 16, 500, 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=800&q=80',
     ARRAY['Gluten', 'Dairy'], 'Sourdough, mozzarella, cremini & shiitake mushrooms, caramelized onions, chilli honey', 'Medium', TRUE, TRUE),

    -- Burgers
    (v_item_veg_burger, v_rest_id, v_cat_burgers, v_st_main, 'Double Smash Crispy Veg Brioche Burger',
     'Two seared spiced garden & chickpea-herb patties, aged cheddar, caramelized onions, and eggless burger sauce.',
     35000, 'veg', 14, 500, 'https://images.unsplash.com/photo-1550547660-d9450f859349?auto=format&fit=crop&w=800&q=80',
     ARRAY['Gluten', 'Dairy'], 'Eggless brioche bun, crispy veggie patties, aged cheddar, pickles, roasted garlic dip', 'Medium', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444414', v_rest_id, v_cat_burgers, v_st_main, 'Crispy Halloumi & Avocado Burger',
     'Golden panko-crusted halloumi, smashed avocado, pickled slaw, and chipotle mayo on toasted brioche.',
     34000, 'veg', 13, 500, 'https://images.unsplash.com/photo-1550547660-d9450f859349?auto=format&fit=crop&w=800&q=80',
     ARRAY['Gluten', 'Dairy'], 'Brioche bun, halloumi cheese, avocado, red cabbage slaw', 'Mild', FALSE, TRUE),

    -- Beverages
    (v_item_mango_lassi, v_rest_id, v_cat_bev, v_st_bev, 'Alphonso Saffron Lassi',
     'Churned probiotic curd blended with Ratnagiri Alphonso mango pulp, saffron strands, and pistachio.',
     18000, 'veg', 5, 500, 'https://images.unsplash.com/photo-1527661591475-527312dd65f5?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Tree Nuts'], 'Fresh curd, Alphonso mango, Kashmiri saffron, pistachios', 'None', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444416', v_rest_id, v_cat_bev, v_st_bev, 'Artisanal Cold Brew Tonic',
     '18-hour single-origin Chikmagalur cold brew poured over botanical tonic water and orange peel.',
     21000, 'veg', 4, 1800, 'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=800&q=80',
     ARRAY[]::TEXT[], 'Single-origin Arabica coffee, tonic water, Valencia orange zest', 'None', FALSE, TRUE),

    -- Desserts
    ('44444444-4444-4444-8444-444444444417', v_rest_id, v_cat_des, v_st_des, 'Warm Gulab Jamun Cheesecake',
     'Creamy baked cardamom cheesecake crowned with warm saffron-soaked gulab jamun and rose petals.',
     29000, 'veg', 8, 500, 'https://images.unsplash.com/photo-1551024601-bec78aea704b?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Gluten', 'Tree Nuts'], 'Cream cheese, khoya, cardamom, saffron syrup, pistachios', 'None', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444418', v_rest_id, v_cat_des, v_st_des, 'Eggless Belgian Dark Chocolate Lava Cake',
     'Warm 100% eggless 70% dark chocolate fondant with a molten ganache center and Madagascar vanilla bean gelato.',
     31000, 'veg', 12, 500, 'https://images.unsplash.com/photo-1624353365286-3f8d62daad51?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Gluten'], '100% eggless 70% Belgian dark chocolate, cultured butter, vanilla bean gelato', 'None', TRUE, TRUE),

    -- Special Offers & Unavailable Demo Item
    ('44444444-4444-4444-8444-444444444419', v_rest_id, v_cat_offers, v_st_main, 'Royal Vegetarian Feast Combo',
     'Includes Charred Paneer Tikka, 24-Hour Dal Makhani, 2 Garlic Naans, and 2 Alphonso Saffron Lassis.',
     79900, 'veg', 20, 500, 'https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Gluten', 'Tree Nuts'], 'Paneer tikka, dal makhani, garlic naan, mango lassi combo', 'Medium', TRUE, TRUE),

    ('44444444-4444-4444-8444-444444444420', v_rest_id, v_cat_offers, v_st_tandoor, 'Seasonal Kashmiri Morel (Gucchi) Pulao',
     'Limited weekend wild-harvested Himalayan morel mushroom pulao — currently sold out for this service.',
     95000, 'veg', 25, 500, 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=800&q=80',
     ARRAY['Dairy', 'Tree Nuts'], 'Himalayan gucchi mushrooms, aged basmati, saffron, pistachios', 'None', FALSE, FALSE)
  ON CONFLICT (id) DO NOTHING;

  -- 7. Menu Customizations
  INSERT INTO public.menu_customizations (id, menu_item_id, group_name, option_name, selection_type, is_required, price_delta_paise, sort_order)
  VALUES
    ('66666666-6666-4666-8666-666666666601', v_item_paneer_tikka, 'Spice Level', 'Mild Herb', 'single', FALSE, 0, 1),
    ('66666666-6666-4666-8666-666666666602', v_item_paneer_tikka, 'Spice Level', 'Medium Classic', 'single', FALSE, 0, 2),
    ('66666666-6666-4666-8666-666666666603', v_item_paneer_tikka, 'Spice Level', 'Fiery Angara', 'single', FALSE, 0, 3),
    ('66666666-6666-4666-8666-666666666604', v_item_paneer_tikka, 'Add-ons', 'Extra Mint Chutney & Lachha', 'multiple', FALSE, 3000, 4),

    ('66666666-6666-4666-8666-666666666605', v_item_margherita, 'Crust Style', 'Classic Neapolitan', 'single', FALSE, 0, 1),
    ('66666666-6666-4666-8666-666666666606', v_item_margherita, 'Crust Style', 'Cheese Burst Crust', 'single', FALSE, 9000, 2),
    ('66666666-6666-4666-8666-666666666607', v_item_margherita, 'Toppings', 'Extra Burrata Ball', 'multiple', FALSE, 12000, 3),
    ('66666666-6666-4666-8666-666666666608', v_item_margherita, 'Toppings', 'Truffle Drizzle', 'multiple', FALSE, 6000, 4),

    ('66666666-6666-4666-8666-666666666609', v_item_veg_burger, 'Add-ons', 'Extra Aged Cheddar', 'multiple', FALSE, 4500, 1),
    ('66666666-6666-4666-8666-666666666610', v_item_veg_burger, 'Add-ons', 'Side Truffle Fries', 'multiple', FALSE, 9500, 2),

    ('66666666-6666-4666-8666-666666666611', v_item_paneer_makhani, 'Portion', 'Regular Bowl', 'single', FALSE, 0, 1),
    ('66666666-6666-4666-8666-666666666612', v_item_paneer_makhani, 'Portion', 'Family Share Pot', 'single', FALSE, 24000, 2)
  ON CONFLICT (id) DO NOTHING;

  -- 8. Ingredients & Recipes
  INSERT INTO public.ingredients (id, restaurant_id, name, unit, current_stock, min_threshold, cost_per_unit_paise)
  VALUES
    (v_ing_paneer, v_rest_id, 'Fresh Malai Paneer', 'kg', 25.000, 5.000, 42000),
    (v_ing_mushrooms, v_rest_id, 'Button & Wild Mushrooms', 'kg', 24.000, 5.000, 34000),
    (v_ing_flour, v_rest_id, 'Artisan Sourdough & Naan Flour', 'kg', 50.000, 10.000, 8000),
    (v_ing_mozzarella, v_rest_id, 'Fresh Mozzarella & Burrata', 'kg', 18.000, 4.000, 68000),
    (v_ing_mango, v_rest_id, 'Alphonso Mango Pulp', 'litre', 16.000, 3.000, 29000),
    (v_ing_butter, v_rest_id, 'Cultured White Butter', 'kg', 14.000, 2.500, 54000)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.recipes (menu_item_id, ingredient_id, quantity_required)
  VALUES
    (v_item_paneer_tikka, v_ing_paneer, 0.220),
    (v_item_paneer_makhani, v_ing_paneer, 0.240),
    (v_item_paneer_makhani, v_ing_butter, 0.060),
    (v_item_dal_makhani, v_ing_butter, 0.050),
    (v_item_garlic_naan, v_ing_flour, 0.120),
    (v_item_garlic_naan, v_ing_butter, 0.025),
    (v_item_margherita, v_ing_flour, 0.250),
    (v_item_margherita, v_ing_mozzarella, 0.150),
    (v_item_mango_lassi, v_ing_mango, 0.150)
  ON CONFLICT (menu_item_id, ingredient_id) DO NOTHING;
END;
$$;
