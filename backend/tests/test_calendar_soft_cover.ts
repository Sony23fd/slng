import prisma from '../src/db';

async function testCalendarSoftCover() {
  console.log('=== TEST: CALENDAR SOFT COVER & BASE CALCULATION ===\n');

  // 1. Check templates in database
  const t1 = await prisma.producttemplate.findFirst({
    where: { template_name: 'Ширээний календарь А5 (Зөөлөн суурьтай 300гр, 26 нүүр, Спираль)' }
  });
  console.log('[1] Template 1 (Ширээний зөөлөн суурьтай):', t1 ? 'FOUND' : 'MISSING');
  if (t1) {
    const od = t1.order_data as any;
    console.log(' - Category:', t1.category);
    console.log(' - Binding:', t1.binding_type);
    console.log(' - Materials count:', od?.materials?.length);
    const hasCardboard = od?.materials?.some((m: any) => m.material_name.includes('Картон'));
    const hasStand = od?.materials?.some((m: any) => m.material_name.includes('Хайрцаг') || m.notes.includes('Зөөлөн суурь'));
    const hasHardcoverOp = od?.operations?.some((o: any) => o.operation_name.includes('Хатуу хавтас'));
    const hasSpiralOp = od?.operations?.some((o: any) => o.operation_name.includes('Спираль'));
    console.log(' - Has Cardboard:', hasCardboard, '(expected: false)');
    console.log(' - Has Soft Stand (300g):', hasStand, '(expected: true)');
    console.log(' - Has Hardcover Op:', hasHardcoverOp, '(expected: false)');
    console.log(' - Has Spiral Op:', hasSpiralOp, '(expected: true)');

    if (hasCardboard || !hasStand || hasHardcoverOp || !hasSpiralOp) {
      throw new Error('Template 1 validation failed!');
    }
  } else {
    throw new Error('Template 1 not found!');
  }

  // 2. Check Template 2
  const t2 = await prisma.producttemplate.findFirst({
    where: { template_name: 'Ханын календарь А3 (13 нүүр, 250гр матт, Спираль үдээстэй, Зөөлөн)' }
  });
  console.log('\n[2] Template 2 (Ханын зөөлөн календарь):', t2 ? 'FOUND' : 'MISSING');
  if (t2) {
    const od = t2.order_data as any;
    console.log(' - Category:', t2.category);
    console.log(' - Binding:', t2.binding_type);
    console.log(' - Materials count:', od?.materials?.length);
    const hasCardboard = od?.materials?.some((m: any) => m.material_name.includes('Картон'));
    const hasStand = od?.materials?.some((m: any) => m.material_name.includes('Хайрцаг') || m.notes.includes('суурь'));
    const hasHardcoverOp = od?.operations?.some((o: any) => o.operation_name.includes('Хатуу хавтас'));
    const hasSpiralOp = od?.operations?.some((o: any) => o.operation_name.includes('Спираль'));
    console.log(' - Has Cardboard:', hasCardboard, '(expected: false)');
    console.log(' - Has Stand:', hasStand, '(expected: false)');
    console.log(' - Has Hardcover Op:', hasHardcoverOp, '(expected: false)');
    console.log(' - Has Spiral Op:', hasSpiralOp, '(expected: true)');

    if (hasCardboard || hasStand || hasHardcoverOp || !hasSpiralOp) {
      throw new Error('Template 2 validation failed!');
    }
  } else {
    throw new Error('Template 2 not found!');
  }

  // 3. Verify MasterPrice items
  const boxboardPrice = await prisma.masterprice.findFirst({
    where: { item_name: 'Хайрцагны цаас 300гр A0 (889x1194)' }
  });
  console.log('\n[3] MasterPrice Хайрцагны цаас 300гр:', boxboardPrice ? `Cost: ${boxboardPrice.unit_cost}₮` : 'MISSING');
  if (!boxboardPrice) throw new Error('Boxboard price missing!');

  const wire716Price = await prisma.masterprice.findFirst({
    where: { item_name: 'Нуруу 7/16 0.5, Хятад, 7/16' }
  });
  console.log('MasterPrice Нуруу 7/16 0.5:', wire716Price ? `Cost: ${wire716Price.unit_cost}₮` : 'MISSING');
  if (!wire716Price) throw new Error('Wire 7/16 price missing!');

  console.log('\n✅ ALL CALENDAR SOFT COVER CHECKS PASSED!');
}

testCalendarSoftCover()
  .catch(err => {
    console.error('Test failed:', err);
    process.exit(1);
  })
  .finally(() => process.exit(0));
