import prisma from '../src/db';

async function syncCategoriesAndCleanup() {
  console.log('=== STEP 1: CLEANING CONSTANTS TABLE ===');

  // 1. Delete redundant / duplicate categories from constant table
  const deleteRes = await prisma.constant.deleteMany({
    where: {
      type: 'CATEGORY',
      value: { in: ['Календарь', 'Бланк', 'Түргэн хэвлэл Konica'] }
    }
  });
  console.log(`Deleted ${deleteRes.count} obsolete category constants ('Календарь', 'Бланк', 'Түргэн хэвлэл Konica').`);

  // Ensure all 29 product_category items exist in constant table with type: 'CATEGORY'
  const allProductCategories = await prisma.product_category.findMany({
    orderBy: { sort_order: 'asc' }
  });
  console.log(`Canonical product_category count: ${allProductCategories.length}`);

  for (const pc of allProductCategories) {
    const existing = await prisma.constant.findFirst({
      where: { type: 'CATEGORY', value: pc.name }
    });
    if (!existing) {
      await prisma.constant.create({
        data: {
          type: 'CATEGORY',
          value: pc.name,
          description: `${pc.name} бүтээгдэхүүний ангилал`
        }
      });
      console.log(`Created missing category constant: "${pc.name}"`);
    }
  }

  // Clean duplicate order statuses in constant table
  const deleteStatusRes = await prisma.constant.deleteMany({
    where: {
      type: 'ORDER_STATUS',
      value: { in: ['Бэлэн болсон', 'Хэвлэлт'] }
    }
  });
  console.log(`Deleted ${deleteStatusRes.count} redundant order status constants ('Бэлэн болсон', 'Хэвлэлт').`);

  // Verify constant CATEGORY count
  const remainingCatConstants = await prisma.constant.findMany({
    where: { type: 'CATEGORY' }
  });
  console.log(`Total remaining CATEGORY constants: ${remainingCatConstants.length} (expected: 29)`);

  console.log('\n=== STEP 2: FIXING PRODUCT TEMPLATES ===');

  // 1. Fix template 86 or any Carbonless template miscategorized as 'Маягт'
  const miscategorizedForms = await prisma.producttemplate.findMany({
    where: {
      category: 'Маягт',
      template_name: { contains: 'Хортой маягт' }
    }
  });
  for (const t of miscategorizedForms) {
    const od = (t.order_data as any) || {};
    if (od.category) od.category = 'Хортой маягт';
    if (od.specifications?.category) od.specifications.category = 'Хортой маягт';
    await prisma.producttemplate.update({
      where: { id: t.id },
      data: {
        category: 'Хортой маягт',
        order_data: od
      }
    });
    console.log(`Fixed Template [${t.id}] "${t.template_name}": category -> "Хортой маягт"`);
  }

  // 2. Standardize template names from 'Календарь' to 'Календар'
  const calendarTemplates = await prisma.producttemplate.findMany({
    where: {
      OR: [
        { template_name: { contains: 'Календарь' } },
        { template_name: { contains: 'календарь' } }
      ]
    }
  });
  for (const t of calendarTemplates) {
    const newName = t.template_name.replace(/Календарь/g, 'Календар').replace(/календарь/g, 'календар');
    const newNotes = t.notes ? t.notes.replace(/Календарь/g, 'Календар').replace(/календарь/g, 'календар') : t.notes;
    const od = (t.order_data as any) || {};
    if (od.notes) od.notes = od.notes.replace(/Календарь/g, 'Календар').replace(/календарь/g, 'календар');
    if (od.category === 'Календарь') od.category = 'Календар';
    if (od.specifications?.category === 'Календарь') od.specifications.category = 'Календар';

    await prisma.producttemplate.update({
      where: { id: t.id },
      data: {
        template_name: newName,
        notes: newNotes,
        category: 'Календар',
        order_data: od
      }
    });
    console.log(`Updated Template [${t.id}] title: "${t.template_name}" -> "${newName}"`);
  }

  // 3. Fix Cyrillic letter sizes in templates
  const cyrillicTemplates = await prisma.producttemplate.findMany({
    where: {
      OR: [
        { size: 'А4' },
        { size: 'А3 (8 гарах)' },
        { size: 'А3 (6 гарах)' }
      ]
    }
  });
  for (const t of cyrillicTemplates) {
    const newSize = t.size === 'А4' ? 'A4' : t.size === 'А3 (8 гарах)' ? 'A3 (8 гарах)' : 'A3 (6 гарах)';
    const od = (t.order_data as any) || {};
    if (od.size) od.size = newSize;
    if (od.specifications?.size) od.specifications.size = newSize;

    await prisma.producttemplate.update({
      where: { id: t.id },
      data: {
        size: newSize,
        order_data: od
      }
    });
    console.log(`Fixed Template [${t.id}] Cyrillic size: "${t.size}" -> "${newSize}"`);
  }

  console.log('\n=== STEP 3: FIXING ORDERS & QUOTES ===');

  const oldCatOrders = await prisma.order.findMany({
    where: {
      category: { in: ['Календарь', 'Бланк', 'Түргэн хэвлэл Konica'] }
    }
  });
  console.log(`Found ${oldCatOrders.length} orders with obsolete categories.`);
  for (const o of oldCatOrders) {
    let newCat = o.category;
    if (o.category === 'Календарь') newCat = 'Календар';
    if (o.category === 'Бланк') newCat = 'Албан бланк';
    if (o.category === 'Түргэн хэвлэл Konica') newCat = 'Түргэн хэвлэл';

    await prisma.order.update({
      where: { id: o.id },
      data: { category: newCat }
    });
    console.log(`Updated Order [${o.id}] "${o.order_number}": category "${o.category}" -> "${newCat}"`);
  }

  console.log('\n✅ DATABASE CLEANUP COMPLETE!');
}

syncCategoriesAndCleanup()
  .catch(err => {
    console.error('Migration failed:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
