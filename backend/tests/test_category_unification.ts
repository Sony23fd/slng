import prisma from '../src/db';

async function testCategoryUnification() {
  console.log('=== TEST: CATEGORY & DATA UNIFICATION ===\n');

  // 1. Check constant table categories
  console.log('[1] Checking constant table (type: "CATEGORY")...');
  const catConstants = await prisma.constant.findMany({
    where: { type: 'CATEGORY' }
  });
  console.log(` - Total category constants: ${catConstants.length}`);

  const hasSoftCalendar = catConstants.some(c => c.value === 'Календарь');
  const hasRawBlank = catConstants.some(c => c.value === 'Бланк');
  const hasKonicaQuick = catConstants.some(c => c.value === 'Түргэн хэвлэл Konica');

  console.log(' - Has "Календарь":', hasSoftCalendar, '(expected: false)');
  console.log(' - Has "Бланк":', hasRawBlank, '(expected: false)');
  console.log(' - Has "Түргэн хэвлэл Konica":', hasKonicaQuick, '(expected: false)');

  if (hasSoftCalendar || hasRawBlank || hasKonicaQuick) {
    throw new Error('FAILED: Obsolete categories found in constant table!');
  }

  // Check 1:1 match with product_category
  const productCategories = await prisma.product_category.findMany();
  console.log(` - Canonical product_category count: ${productCategories.length}`);
  if (catConstants.length !== productCategories.length) {
    throw new Error(`FAILED: Count mismatch! Constants: ${catConstants.length}, product_category: ${productCategories.length}`);
  }

  const pcNames = new Set(productCategories.map(pc => pc.name));
  for (const c of catConstants) {
    if (!pcNames.has(c.value)) {
      throw new Error(`FAILED: Constant category "${c.value}" does not exist in product_category!`);
    }
  }
  console.log(' - 1:1 match between constant and product_category: PASSED');

  // 2. Check product templates
  console.log('\n[2] Checking product templates...');
  const tpls = await prisma.producttemplate.findMany();
  console.log(` - Total templates: ${tpls.length}`);

  for (const t of tpls) {
    if (t.category === 'Календарь' || t.category === 'Бланк') {
      throw new Error(`FAILED: Template [${t.id}] "${t.template_name}" has obsolete category "${t.category}"!`);
    }
    if (/календарь/i.test(t.template_name)) {
      throw new Error(`FAILED: Template [${t.id}] "${t.template_name}" still has soft sign in name!`);
    }
    if (t.size && /^[АВ]/.test(t.size)) {
      throw new Error(`FAILED: Template [${t.id}] "${t.template_name}" uses Cyrillic size "${t.size}"!`);
    }
    if (t.template_name.includes('Хортой маягт') && t.category !== 'Хортой маягт') {
      throw new Error(`FAILED: Template [${t.id}] "${t.template_name}" should have category "Хортой маягт", but has "${t.category}"!`);
    }
  }
  console.log(' - All templates category, naming, and size checks: PASSED');

  // 3. Check orders table
  console.log('\n[3] Checking orders table...');
  const orders = await prisma.order.findMany();
  for (const o of orders) {
    if (o.category === 'Календарь' || o.category === 'Бланк' || o.category === 'Түргэн хэвлэл Konica') {
      throw new Error(`FAILED: Order [${o.id}] "${o.order_number}" has obsolete category "${o.category}"!`);
    }
  }
  console.log(' - All orders category checks: PASSED');

  console.log('\n✅ ALL CATEGORY UNIFICATION CHECKS PASSED SUCCESSFULLY!');
}

testCategoryUnification()
  .catch(err => {
    console.error('Test failed:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
