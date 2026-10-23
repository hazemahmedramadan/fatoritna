(() => {
  const $ = (id) => document.getElementById(id);
  const palette = [
    ['#e8f2e9','#43805b'],['#f5eaf3','#a06f99'],['#fff0e3','#c3834e'],
    ['#eaf0fb','#6481b2'],['#f5f0df','#a78c46'],['#e8f2f2','#558e8b'],['#f3e9e4','#ad7257']
  ];
  let nextId = 1, nextPersonId = 1;
  let people = [];
  let items = [];
  let mode = 'equal', imageUrl = null, toastTimer, currentReceiptFile = null, cameraStream = null, cameraRequestId = 0, automaticDiscountType = 'amount', automaticDiscountValue = 0;
  const savedTheme=localStorage.getItem('fawartna-theme');
  if(savedTheme==='dark')document.documentElement.dataset.theme='dark';

  const money = (n) => `${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('ar-EG',{minimumFractionDigits:0,maximumFractionDigits:2})} ج.م`;
  const western = (value) => String(value).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
  const safe = (s) => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const sumItems = () => items.reduce((n,i) => n + Math.max(0,Number(i.qty)||0)*Math.max(0,Number(i.price)||0),0);
  const delivery = () => Math.max(0,Number($('deliveryInput').value)||0);
  const service = () => Math.max(0,Number($('serviceInput').value)||0);
  const taxRate = () => Math.max(0,Math.min(100,Number($('taxInput').value)||0));
  const discountRate = () => Math.max(0,Math.min(100,Number($('discountInput').value)||0));
  const effectiveDiscountType = () => $('discountType').value==='auto'?automaticDiscountType:$('discountType').value;
  const discount = () => Math.min(sumItems(),effectiveDiscountType()==='percent'?sumItems()*discountRate()/100:Math.max(0,Number($('discountInput').value)||0));
  const taxableSubtotal = () => Math.max(0,sumItems()-discount());
  const tax = () => taxableSubtotal()*taxRate()/100;
  const total = () => taxableSubtotal()+tax()+delivery()+service();
  const countLabel = n => n===0?'لسه مفيش حد':`${n.toLocaleString('ar-EG')} ${n===2?'شخصين':n===1?'شخص':'أشخاص'}`;
  const orderedQty = (item, personId) => Math.max(0, Number(item.orders?.[personId]) || 0);
  const itemOrderedQty = item => people.reduce((sum,p)=>sum+orderedQty(item,p.id),0);
  const activePeople = () => people.filter(p=>items.some(i=>orderedQty(i,p.id)>0));
  function distributeCents(cents, recipients, result) {
    if(!recipients.length)return;
    const base=Math.floor(cents/recipients.length),remainder=cents-base*recipients.length;
    recipients.forEach((p,index)=>result.set(p.id,(result.get(p.id)||0)+base+(index<remainder?1:0)));
  }
  function syncDiscountControl(){
    const percent=effectiveDiscountType()==='percent',input=$('discountInput');
    $('discountSuffix').textContent=percent?'٪':'ج.م';
    input.setAttribute('aria-label',`${percent?'نسبة الخصم':'قيمة الخصم بالجنيه'}${$('discountType').value==='auto'?'، تلقائي من الفاتورة':''}`);
    input.step=percent?'0.1':'0.01';
    if(percent)input.max='100';else input.removeAttribute('max');
  }
  function setAutomaticDiscount(rate,amount){
    const parsedRate=Number(rate),parsedAmount=Number(amount);
    if(rate!==null&&rate!==undefined&&Number.isFinite(parsedRate)&&parsedRate>0&&parsedRate<=100){automaticDiscountType='percent';automaticDiscountValue=parsedRate;}
    else if(amount!==null&&amount!==undefined&&Number.isFinite(parsedAmount)&&parsedAmount>0){automaticDiscountType='amount';automaticDiscountValue=parsedAmount;}
    else{automaticDiscountType='amount';automaticDiscountValue=0;}
    $('discountType').value='auto';$('discountInput').value=automaticDiscountValue?automaticDiscountValue.toFixed(2):'0';syncDiscountControl();
  }
  function distributeWeightedCents(cents,recipients,weightOf,result){
    const sign=Math.sign(cents),amount=Math.abs(Math.round(cents)),totalWeight=recipients.reduce((sum,p)=>sum+Math.max(0,weightOf(p)),0);
    if(!amount||!totalWeight)return;
    const shares=recipients.map((person,index)=>{const exact=amount*Math.max(0,weightOf(person))/totalWeight,base=Math.floor(exact);return {person,index,base,remainder:exact-base};});
    let remainder=amount-shares.reduce((sum,share)=>sum+share.base,0);
    shares.slice().sort((a,b)=>b.remainder-a.remainder||a.index-b.index).forEach(share=>{if(remainder>0){share.base++;remainder--;}});
    shares.forEach(share=>result.set(share.person.id,(result.get(share.person.id)||0)+sign*share.base));
  }

  function showToast(message) {
    $('toast').textContent = message; $('toast').classList.add('show');
    clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('toast').classList.remove('show'),2600);
  }
  function allocations() {
    const result = new Map(people.map(p=>[p.id,0]));
    if (!people.length) return result;
    const addCents = (personId, amount) => result.set(personId,(result.get(personId)||0)+amount);
    if (mode === 'equal') {
      const cents=Math.round(total()*100);
      const share=Math.floor(cents/people.length), remainder=cents-share*people.length;
      people.forEach((p,i)=>addCents(p.id,share+(i<remainder?1:0)));
    } else {
      const grossByPerson=new Map(people.map(p=>[p.id,0]));let orderedSubtotalCents=0;
      items.forEach(i=>{
        const assigned=itemOrderedQty(i), unitCents=Math.round(Math.max(0,Number(i.price)||0)*100);
        people.forEach(p=>{const qty=orderedQty(i,p.id);if(qty)grossByPerson.set(p.id,(grossByPerson.get(p.id)||0)+unitCents*qty);});
        orderedSubtotalCents+=unitCents*assigned;
      });
      const recipients=activePeople(),invoiceSubtotalCents=Math.round(sumItems()*100),invoiceDiscountCents=Math.round(discount()*100);
      const assignedDiscountCents=invoiceSubtotalCents?Math.min(orderedSubtotalCents,Math.round(invoiceDiscountCents*orderedSubtotalCents/invoiceSubtotalCents)):0;
      distributeWeightedCents(assignedDiscountCents,recipients,p=>grossByPerson.get(p.id)||0,result);
      people.forEach(p=>{const gross=grossByPerson.get(p.id)||0;if(gross)addCents(p.id,gross);});
      // Tax is calculated after discount; tax and delivery go only to people who ordered.
      const afterDiscountCents=Math.max(0,orderedSubtotalCents-assignedDiscountCents);
      distributeCents(Math.round(afterDiscountCents*taxRate()/100)+Math.round(delivery()*100)+Math.round(service()*100),recipients,result);
    }
    return result;
  }
  function renderItems() {
    $('itemsBody').innerHTML=items.map((i,index)=>`<tr data-id="${i.id}">
      <td><input class="name-input" data-field="name" value="${safe(i.name)}" aria-label="اسم الصنف ${index+1}" placeholder="اسم الصنف" /></td>
      <td><input class="qty-input" data-field="qty" type="number" min="1" step="1" value="${safe(i.qty)}" aria-label="كمية ${safe(i.name)}" /></td>
      <td><input data-field="price" type="number" min="0" step="0.01" value="${safe(i.price)}" aria-label="سعر ${safe(i.name)}" /></td>
      <td><button class="delete-item" type="button" aria-label="احذف ${safe(i.name)}" title="حذف الصنف">×</button></td></tr>`).join('');
    $('emptyItems').classList.toggle('hidden',items.length>0);
    $('itemsBody').classList.toggle('hidden',items.length===0);
  }
  function renderPeople() {
    $('peopleList').innerHTML=people.map((p,index)=>{const c=palette[index%palette.length];return `<div class="person-chip"><span class="avatar" style="background:${c[0]};color:${c[1]}">${safe(p.name.trim().slice(0,1)||'؟')}</span><span class="person-name">${safe(p.name)}</span><button class="remove-person" type="button" data-person="${p.id}" aria-label="احذف ${safe(p.name)}" title="حذف">×</button></div>`}).join('');
    $('peopleCount').textContent=countLabel(people.length);
    $('summaryPeople').textContent=countLabel(people.length);
    $('personInput').disabled=people.length>=12;
    $('addPersonBtn').disabled=people.length>=12;
    $('addPersonBtn').style.opacity=people.length>=12?'.5':'';
  }
  function renderAssignment() {
    $('assignmentPanel').classList.toggle('hidden',mode!=='items');
    if(mode!=='items')return;
    if(!people.length){$('assignmentsList').innerHTML='<div class="empty-items">ضيف أصحابك الأول، وبعدها وزّع قطع كل صنف عليهم.</div>';return;}
    if(!items.length){$('assignmentsList').innerHTML='<div class="empty-items">ضيف أصناف الفاتورة عشان تختار مين طلب كل صنف.</div>';return;}
    $('assignmentsList').innerHTML=items.map(i=>{
      const quantity=Math.max(0,Math.floor(Number(i.qty)||0)),assigned=itemOrderedQty(i),left=Math.max(0,quantity-assigned);
      const peopleControls=people.map((p,index)=>{
        const q=orderedQty(i,p.id),remaining=Math.max(0,quantity-assigned+q),c=palette[index%palette.length];
        return `<div class="buyer-qty ${q?'has-qty':''}"><span class="buyer-name"><i class="avatar-mini" style="background:${c[0]};color:${c[1]}">${safe(p.name.trim().slice(0,1)||'؟')}</i>${safe(p.name)}</span><div class="qty-stepper"><button type="button" data-adjust="-1" data-item="${i.id}" data-person="${p.id}" aria-label="قلل حصة ${safe(p.name)}" ${q<=0?'disabled':''}>−</button><input type="number" min="0" max="${remaining}" step="1" value="${q}" data-qty-item="${i.id}" data-person="${p.id}" aria-label="عدد القطع من ${safe(i.name||'الصنف')} لـ ${safe(p.name)}"/><button type="button" data-adjust="1" data-item="${i.id}" data-person="${p.id}" aria-label="زود حصة ${safe(p.name)}" ${q>=remaining||quantity===0?'disabled':''}>＋</button></div></div>`;
      }).join('');
      return `<section class="assignment-item" data-assignment-item="${i.id}"><div class="assignment-item-head"><div><strong>${safe(i.name||'صنف جديد')}</strong><small>${money(i.price)} للقطعة · ${quantity.toLocaleString('ar-EG')} قطع</small></div><strong class="assignment-item-total">${money(i.price*quantity)}</strong></div><div class="buyers-grid">${peopleControls}</div><div class="assignment-remaining ${left===0?'all-assigned':''}">${left===0?'✓ كل القطع اتوزعت':`باقي ${left.toLocaleString('ar-EG')} قطعة محتاجة تتوزع`}</div></section>`;
    }).join('');
  }
  function renderSummary() {
    const alloc=allocations();
    $('grandTotal').textContent=money(total()); $('summaryTotal').innerHTML=`${money(total()).replace(' ج.م','')} <small>ج.م</small>`;
    const breakdown=[`أصناف ${money(sumItems())}`];if(discount()>0)breakdown.push(`خصم −${money(discount())}`);breakdown.push(`ضريبة ${money(tax())}`,`توصيل ${money(delivery())}`,`خدمة ${money(service())}`);$('totalBreakdown').textContent=breakdown.join(' · ');
    $('summaryItems').textContent=`${items.length.toLocaleString('ar-EG')} ${items.length===2?'صنفين':items.length===1?'صنف':'أصناف'}`;
    $('summaryList').innerHTML=people.map((p,index)=>{const c=palette[index%palette.length];const amount=alloc.get(p.id)||0;const units=items.reduce((n,i)=>n+orderedQty(i,p.id),0);const detail=mode==='equal'?'نصيبك بالتساوي':units?`${units.toLocaleString('ar-EG')} قطعة بعد الخصم والرسوم`:'ماطلبتش حاجة — مفيش عليك رسوم';return `<div class="summary-person ${mode==='items'&&!units?'not-ordering':''}"><span class="avatar" style="background:${c[0]};color:${c[1]}">${safe(p.name.trim().slice(0,1)||'؟')}</span><div class="summary-person-info"><strong>${safe(p.name)}</strong><small>${detail}</small></div><span class="person-amount">${money(amount/100)}</span></div>`}).join('') || '<div class="empty-items">ضيف أصحابك عشان تظهر القسمة.</div>';
    const pending=mode==='items'&&items.some(i=>itemOrderedQty(i)<Math.max(0,Math.floor(Number(i.qty)||0)));
    $('summaryStatus')?.classList.toggle('hidden',!pending);
    if($('summaryStatus')&&pending)$('summaryStatus').textContent='لسه في قطع ما اتوزعتش. كمّل التوزيع عشان يكتمل الحساب.';
  }
  function updateProgress(){const current=items.length&&people.length?3:people.length?2:1;document.querySelectorAll('#progressSteps .step').forEach(step=>{const n=Number(step.dataset.step);step.classList.toggle('active',n<=current);step.classList.toggle('complete',n<current);});}
  function render(){renderItems();renderPeople();renderAssignment();renderSummary();updateProgress();}

  function addItem(name='',price=0,qty=1) {
    items.push({id:nextId++,name,qty,price,orders:{}});render();
    const last=$('itemsBody').lastElementChild;last?.querySelector('.name-input')?.focus();
  }
  function addPerson() {
    const input=$('personInput'),name=input.value.trim();if(!name)return showToast('اكتب اسم صاحبك الأول.');
    if(people.length>=12)return showToast('تقدر تضيف لحد ١٢ شخص في الفاتورة.');
    if(people.some(p=>p.name.toLowerCase()===name.toLowerCase()))return showToast('الاسم ده موجود بالفعل.');
    const p={id:nextPersonId++,name};people.push(p);input.value='';render();input.focus();
  }
  function setMode(next) {
    mode=next;$('equalMode').classList.toggle('selected',mode==='equal');$('itemsMode').classList.toggle('selected',mode==='items');
    $('equalMode').setAttribute('aria-selected',mode==='equal');$('itemsMode').setAttribute('aria-selected',mode==='items');render();
  }
  function openPicker(camera=false){const input=$('fileInput');input.value='';if(camera)input.setAttribute('capture','environment');else input.removeAttribute('capture');input.click();}
  function closeCamera(restoreFocus=true){
    cameraRequestId++;
    if(cameraStream){cameraStream.getTracks().forEach(track=>track.stop());cameraStream=null;}
    const video=$('cameraVideo');if(video){video.pause();video.srcObject=null;}
    $('cameraModal').classList.add('hidden');$('capturePhotoBtn').disabled=true;
    if(restoreFocus)$('cameraBtn').focus();
  }
  async function openCamera(){
    if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){
      showToast('التصوير المباشر يحتاج فتح الموقع عبر HTTPS؛ هنفتح الكاميرا بالطريقة المعتادة.');
      openPicker(true);return;
    }
    const modal=$('cameraModal'),video=$('cameraVideo'),status=$('cameraStatus'),capture=$('capturePhotoBtn'),requestId=++cameraRequestId;
    modal.classList.remove('hidden');video.classList.add('hidden');status.textContent='بنفتح الكاميرا…';status.classList.remove('hidden');capture.disabled=true;
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'}}});
      if(requestId!==cameraRequestId){stream.getTracks().forEach(track=>track.stop());return;}
      cameraStream=stream;
      video.srcObject=cameraStream;await video.play();video.classList.remove('hidden');status.classList.add('hidden');capture.disabled=false;capture.focus();
    }catch(error){
      if(requestId!==cameraRequestId)return;
      closeCamera();
      const message=error?.name==='NotAllowedError'?'اسمح للمتصفح باستخدام الكاميرا، أو اختار صورة من جهازك.':'مش قادرين نفتح الكاميرا على الجهاز ده؛ تقدر تختار صورة من جهازك.';
      showToast(message);
    }
  }
  function captureCameraPhoto(){
    const video=$('cameraVideo'),canvas=$('cameraCanvas'),button=$('capturePhotoBtn');
    if(!cameraStream||!video.videoWidth||button.disabled)return;
    button.disabled=true;canvas.width=video.videoWidth;canvas.height=video.videoHeight;
    canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
    canvas.toBlob(blob=>{
      if(!blob){button.disabled=false;return showToast('حصلت مشكلة في حفظ الصورة؛ جرّب تاني.');}
      const file=new File([blob],`فاتورة-${Date.now()}.jpg`,{type:'image/jpeg',lastModified:Date.now()});
      closeCamera();acceptFile(file);
    },'image/jpeg',0.92);
  }
  function reset() {
    people=[];items=[];nextPersonId=1;nextId=1;
    $('deliveryInput').value='0';$('serviceInput').value='0';$('taxInput').value='0';setAutomaticDiscount(null,0);setMode('equal');$('fileInput').value='';currentReceiptFile=null;if(imageUrl)URL.revokeObjectURL(imageUrl);imageUrl=null;
    $('receiptImage').removeAttribute('src');$('uploadPreview').classList.add('hidden');$('uploadEmpty').classList.remove('hidden');$('scanStatus').classList.add('hidden');$('ocrTextDetails').classList.add('hidden');render();showToast('بدأنا فاتورة جديدة.');
  }
  function parseReceipt(text) {
    const normalized=western(text).replace(/[٬،]/g,',').replace(/٫/g,'.');
    const ignored=/subtotal|sub\s*total|total|tax|vat|delivery|service|change|cash|visa|mastercard|discount|balance|amount|الإجمالي|الاجمالي|اجمالي|الاجمالى|المجموع|المطلوب|المتبقي|الضريبة|ضريبه|خدمة|خدمه|توصيل|خصم|نقد|فيزا|كاش|شكر|thanks|receipt|فاتورة|رقم|التاريخ|المتبقى|باقي|رصيد/i;
    const parsed=[];
    for(const raw of normalized.split(/\r?\n/)){
      const line=raw.replace(/[|*_]/g,' ').replace(/\s+/g,' ').trim();if(line.length<3||ignored.test(line))continue;
      const matches=[...line.matchAll(/(?:^|\s)(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,6}(?:[.,]\d{1,2})?)(?:\s*(?:ج\.?م|egp|le))?\s*$/gi)];
      let match=matches.at(-1),amountFirst=false;
      if(!match){match=line.match(/^\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,6}(?:[.,]\d{1,2})?)\s+(.+)$/);amountFirst=Boolean(match);}
      if(!match)continue;
      let rawAmount=match[1];
      if(rawAmount.includes(',')&&rawAmount.includes('.'))rawAmount=rawAmount.replace(/,/g,'');
      else if(rawAmount.includes(',')){const decimals=rawAmount.split(',')[1];rawAmount=decimals.length===3?rawAmount.replace(/,/g,''):rawAmount.replace(',','.');}
      let amount=Number(rawAmount);if(!Number.isFinite(amount)||amount<=0||amount>100000)continue;
      let name=amountFirst?match[2].trim():line.slice(0,match.index+match[0].length).replace(match[0],'').replace(/[\s:：#-]+$/,'').trim();
      const qtyMatch=name.match(/^(\d+)\s*[x×]\s*(.+)$/i);const qty=qtyMatch?Math.max(1,Number(qtyMatch[1])||1):1;
      if(qtyMatch)name=qtyMatch[2].trim();if(name.length<2||!/[\p{L}]{2}/u.test(name))continue;
      const unitPrice=amount/qty, existing=parsed.find(x=>x.name===name&&Math.abs(x.price-unitPrice)<0.01);
      if(existing)existing.qty+=qty;else parsed.push({name,price:unitPrice,qty});if(parsed.length===20)break;
    }
    return parsed;
  }
  function ignoredReceiptLine(text){return /subtotal|sub\s*total|total|tax|vat|delivery|service|change|cash|visa|mastercard|discount|balance|amount|الإجمالي|الاجمالي|اجمالي|الاجمالى|المجموع|المطلوب|المتبقي|الضريبة|ضريبه|خدمة|خدمه|توصيل|خصم|نقد|فيزا|كاش|شكر|thanks|receipt|فاتورة|رقم|التاريخ|المتبقى|باقي|رصيد/i.test(text);}
  function parseReceiptTsv(tsv,imageWidth){
    const words=String(tsv||'').split(/\r?\n/).slice(1).map(row=>{
      const c=row.split('\t');if(Number(c[0])!==5)return null;
      const text=western(c.slice(11).join(' ').trim());if(!text)return null;
      return {text,left:Number(c[6])||0,top:Number(c[7])||0,width:Number(c[8])||0,height:Number(c[9])||0,confidence:Number(c[10])||0};
    }).filter(w=>w&&w.confidence>=12).sort((a,b)=>(a.top+a.height/2)-(b.top+b.height/2));
    const lines=[];
    for(const word of words){
      const center=word.top+word.height/2,tolerance=Math.max(9,Math.min(17,word.height*.8));
      let line=lines.find(row=>Math.abs(row.center-center)<=tolerance);
      if(!line){line={center,words:[]};lines.push(line);}line.words.push(word);line.center=line.words.reduce((n,w)=>n+w.top+w.height/2,0)/line.words.length;
    }
    const parsed=[];
    for(const line of lines){
      const rowText=line.words.map(w=>w.text).join(' ');if(ignoredReceiptLine(rowText))continue;
      const numeric=line.words.map(w=>{const token=w.text.replace(/[^\d.,]/g,'');if(!/^\d[\d.,]*$/.test(token))return null;const value=receiptNumber(token);return value>0?{value,x:(w.left+w.width/2)/imageWidth}:null;}).filter(Boolean).sort((a,b)=>a.x-b.x);
      const nameWords=line.words.filter(w=>/[\p{L}]{2}/u.test(w.text)&&!/^\d/.test(w.text)).sort((a,b)=>b.left-a.left);
      if(!numeric.length||!nameWords.length)continue;
      const name=nameWords.map(w=>w.text).join(' ').replace(/\s+/g,' ').trim();if(name.length<2)continue;
      let qtyIndex=-1;
      if(numeric.length>=2){const rightmost=numeric.length-1,candidate=numeric[rightmost];if(candidate.x>.43&&Number.isInteger(candidate.value)&&candidate.value<=99)qtyIndex=rightmost;}
      const qty=qtyIndex>=0?Math.max(1,numeric[qtyIndex].value):1;
      const priceCandidates=numeric.filter((_,index)=>index!==qtyIndex);
      const price=priceCandidates.length>=2?priceCandidates[1].value:priceCandidates[0]?.value;
      if(!price||price>100000)continue;
      const existing=parsed.find(i=>i.name===name&&Math.abs(i.price-price)<.01);
      if(existing)existing.qty+=qty;else parsed.push({name,price,qty});
      if(parsed.length>=30)break;
    }
    return parsed;
  }
  function receiptNumber(raw){
    if(!raw)return 0;let value=western(raw).replace(/[٬،]/g,',').replace(/٫/g,'.').trim();
    if(value.includes(',')&&value.includes('.'))value=value.replace(/,/g,'');
    else if(value.includes(',')){const tail=value.split(',')[1];value=tail.length===3?value.replace(/,/g,''):value.replace(',','.');}
    return Math.max(0,Number(value)||0);
  }
  function extractReceiptCharges(text,subtotal){
    let explicitTaxRate=null,taxAmount=null,deliveryAmount=0,serviceAmount=0,discountRate=null,discountAmount=0;
    const lines=western(text).replace(/[٬،]/g,',').replace(/٫/g,'.').split(/\r?\n/);
    for(const raw of lines){
      const line=raw.replace(/\s+/g,' ').trim();if(!line)continue;
      const rateMatch=line.match(/(\d{1,3}(?:[.,]\d+)?)\s*[%٪]/);
      const amountMatch=line.match(/(?:^|\s)(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,6}(?:[.,]\d{1,2})?)\s*(?:ج\.?م|egp|le)?\s*$/i);
      if(/discount|خصم/i.test(line)){
        if(rateMatch)discountRate=receiptNumber(rateMatch[1]);
        else if(amountMatch)discountAmount+=receiptNumber(amountMatch[1]);
        continue;
      }
      if(/vat|tax|ضريبة|ضريبه/i.test(line)){
        if(rateMatch){explicitTaxRate=receiptNumber(rateMatch[1]);continue;}
        if(amountMatch)taxAmount=receiptNumber(amountMatch[1]);
      } else if(/delivery|shipping|service|توصيل|خدمة|خدمه/i.test(line)&&!/subtotal|total|الإجمالي|اجمالي|المجموع/i.test(line)){
        if(amountMatch){let amount=receiptNumber(amountMatch[1]);if(rateMatch)amount=subtotal*receiptNumber(rateMatch[1])/100;const mentionsDelivery=/delivery|shipping|توصيل/i.test(line),mentionsService=/service|خدمة|خدمه/i.test(line);if(mentionsService&&!mentionsDelivery)serviceAmount+=amount;else deliveryAmount+=amount;}
      }
    }
    const taxableSubtotal=Math.max(0,subtotal-(discountRate!==null?subtotal*discountRate/100:discountAmount));
    return {taxRate:explicitTaxRate??(taxAmount&&taxableSubtotal?taxAmount/taxableSubtotal*100:null),delivery:deliveryAmount,service:serviceAmount,discountRate,discountAmount};
  }
  function isLocalApp(){return location.protocol==='http:'||location.protocol==='https:';}
  function readFileAsDataUrl(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(new Error('تعذر تجهيز صورة الفاتورة.'));reader.readAsDataURL(file);});}
  async function tryLocalVision(file,label){
    if(!isLocalApp())throw new Error('افتح فاتورتنا من رابط الموقع المنشور لتفعيل Gemini.');
    label.textContent='بنحلل الفاتورة بالنموذج الذكي على جهازك…';
    try{
      const dataUrl=await readFileAsDataUrl(file),image=dataUrl.split(',')[1];
      const response=await fetch('/api/extract',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({image,mime_type:file.type||'image/jpeg'})});
      const responseText=await response.text();let result;
      try{result=JSON.parse(responseText);}catch{throw new Error(response.status===404?'خدمة تحليل Gemini غير موجودة على Vercel. تأكد أن الملف في api/extract.py ثم أعد النشر.':`الخادم رجع استجابة غير مفهومة (${response.status}).`);}
      if(!response.ok)throw new Error(result.error||'النموذج المحلي مش متاح.');
      const found=(result.items||[]).filter(row=>row.name&&Number(row.qty)>0&&Number(row.price)>=0);
      if(!found.length)throw new Error('النموذج لم يجد أصنافًا واضحة.');
      items=found.map(row=>({id:nextId++,name:String(row.name),qty:Number(row.qty),price:Number(row.price),orders:{}}));
      const subtotal=items.reduce((sum,item)=>sum+item.qty*item.price,0);
      setAutomaticDiscount(result.discount_rate,result.discount_amount);
      const taxBase=taxableSubtotal();
      if(Number.isFinite(Number(result.tax_rate))&&result.tax_rate!==null)$('taxInput').value=Number(result.tax_rate).toFixed(2);
      else if(Number.isFinite(Number(result.tax_amount))&&Number(result.tax_amount)>0&&taxBase>0)$('taxInput').value=(Number(result.tax_amount)/taxBase*100).toFixed(2);
      else $('taxInput').value='0';
      if(Number.isFinite(Number(result.delivery)))$('deliveryInput').value=Number(result.delivery).toFixed(2);
      if(Number.isFinite(Number(result.service)))$('serviceInput').value=Number(result.service).toFixed(2);
      const notes=[`النموذج: ${result.model||'محلي'}`,`الإجمالي المطبوع: ${result.printed_total==null?'غير واضح':money(result.printed_total)}`,...(result.warnings||[])];
      $('ocrText').textContent=notes.join('\n');$('ocrTextDetails').classList.remove('hidden');render();
      label.textContent=`النموذج المحلي استخرج ${found.length.toLocaleString('ar-EG')} أصناف. راجع الكميات والأسعار والتنبيهات قبل التقسيم.`;
      showToast(`اتقرأت ${found.length} أصناف بالنموذج المحلي — راجعها.`);
      return true;
    }catch(error){
      throw error;
    }
  }
  async function runOcr(file) {
    const status=$('scanStatus'),label=$('scanText');status.classList.remove('hidden','done','error');$('scanStatus').querySelector('.spinner').classList.remove('hidden');label.textContent='بنجهّز قارئ الفواتير…';
    $('retryScanBtn').classList.add('hidden');$('changeScanBtn').classList.add('hidden');
    $('ocrTextDetails').classList.add('hidden');$('ocrText').textContent='';
    let worker=null,recognizedText='';
    try{
      await tryLocalVision(file,label);finishOcrStatus();return;
      if(!window.Tesseract){
        let loadError;
        for(const src of ['https://cdn.jsdelivr.net/npm/tesseract.js@5.0.0/dist/tesseract.min.js','https://unpkg.com/tesseract.js@5.0.0/dist/tesseract.min.js']){
          try{await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=src;s.onload=resolve;s.onerror=()=>reject(new Error('تعذر تحميل مكتبة القراءة'));document.head.append(s);});if(window.Tesseract)break;}catch(e){loadError=e;}
        }
        if(!window.Tesseract)throw loadError||new Error('تعذر تحميل مكتبة القراءة');
      }
      const logger=m=>{
        if(m.status==='loading tesseract core')label.textContent='بنحمّل محرّك قراءة الفواتير…';
        else if(m.status==='loading language traineddata')label.textContent='بنحمّل اللغة العربية والإنجليزية أول مرة…';
        else if(m.status==='initializing api')label.textContent='بنجهّز اللغة…';
        else if(m.status==='recognizing text')label.textContent=`بنقرأ الفاتورة… ${Math.round((m.progress||0)*100)}٪`;
      };
      const workerOptions={
        workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@5.0.0/dist/worker.min.js',
        corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.0.0',
        langPath:'https://tessdata.projectnaptha.com/4.0.0',
        cacheMethod:'write',logger,errorHandler:error=>console.error('فاتورتنا OCR:',error)
      };
      try{worker=await window.Tesseract.createWorker('ara+eng',1,workerOptions);}
      catch{label.textContent='هنجرّب قراءة الفاتورة بالإنجليزي…';worker=await window.Tesseract.createWorker('eng',1,workerOptions);}
      await worker.setParameters({tessedit_pageseg_mode:'6',preserve_interword_spaces:'1'});
      const variants=await prepareReceiptImages(file);let candidates=[];
      const passes=[{image:variants.gray,psm:'6',name:'القراءة المحسّنة'},{image:variants.binary,psm:'11',name:'قراءة النصوص المتفرقة'},{image:variants.original,psm:'4',name:'قراءة أعمدة الفاتورة'}];
      for(let index=0;index<passes.length;index++){
        const pass=passes[index];label.textContent=`بنراجع الفاتورة بأكتر من طريقة… ${index+1} من ${passes.length}`;
        await worker.setParameters({tessedit_pageseg_mode:pass.psm,preserve_interword_spaces:'1'});
        const result=await worker.recognize(pass.image,{}, {text:true,tsv:true});const text=result.data.text||'';const rows=parseReceipt(text),tableRows=parseReceiptTsv(result.data.tsv,pass.image.width);
        candidates.push({text,rows,score:scoreReceiptRead(rows,text),name:pass.name});
        candidates.push({text,rows:tableRows,score:scoreReceiptRead(tableRows,text)+1,name:`${pass.name} · قراءة الجدول`});
      }
      let best=candidates.sort((a,b)=>b.score-a.score)[0]||{text:'',rows:[]};
      let recognized=best.text,found=best.rows;recognizedText=recognized;
      if(!found.length){
        label.textContent='هنجرّب قراءة الأرقام بطريقة تانية…';
        await worker.reinitialize('eng',1);
        const result=await worker.recognize(variants.gray);recognized=result.data.text||recognized;recognizedText=recognized;found=parseReceipt(result.data.text||'');
      }
      $('ocrText').textContent=recognized.trim()||'مفيش نص واضح في الصورة.';
      await worker.terminate();worker=null;
      if(found.length){items=found.map(x=>({...x,id:nextId++,orders:{}}));const charges=extractReceiptCharges(recognized,found.reduce((n,i)=>n+i.price*i.qty,0));setAutomaticDiscount(charges.discountRate,charges.discountAmount);if(charges.taxRate!==null)$('taxInput').value=charges.taxRate.toFixed(2);if(charges.delivery>0)$('deliveryInput').value=charges.delivery.toFixed(2);if(charges.service>0)$('serviceInput').value=charges.service.toFixed(2);render();$('ocrTextDetails').classList.remove('hidden');label.textContent=`لقينا ${found.length.toLocaleString('ar-EG')} أصناف. راجع الأسماء والأسعار والخصم والضريبة قبل ما تكمل.`;showToast(`اتقرأت ${found.length} أصناف — راجعها بسرعة.`);}
      else{label.textContent='ماقدرتش ألقط أصناف وأسعار مؤكدة. جرّب صورة أوضح أو راجع النص اللي اتقري وضيف البنود يدويًا.';$('ocrTextDetails').classList.remove('hidden');showToast('النص موجود للمراجعة، بس مفيش أسعار واضحة.');}
      finishOcrStatus();
    }catch(e){
      if(worker){try{await worker.terminate();}catch{}}
      console.error('فاتورتنا OCR:',e);
      if(recognizedText){$('ocrText').textContent=recognizedText.trim();$('ocrTextDetails').classList.remove('hidden');label.textContent='اتقرت الكتابة، لكن حصلت مشكلة وإحنا بنرتب الأصناف. النص ظاهر للمراجعة؛ جرّب الصورة تاني أو أضف الأصناف يدويًا.';showToast('ظهر النص المقروء للمراجعة، وجرب رفع الصورة مرة تانية.');}
      else{label.textContent='تعذرت القراءة التلقائية. اتأكد من الإنترنت وجرّب صورة أوضح، أو أضف الأصناف يدويًا.';showToast('القراءة محتاجة اتصال إنترنت أول مرة؛ تقدر تكمل يدويًا.');}
      finishOcrStatus(true);
    }
  }
  function finishOcrStatus(isError=false){$('scanStatus').classList.add('done');$('scanStatus').classList.toggle('error',isError);$('scanStatus').querySelector('.spinner').classList.add('hidden');$('retryScanBtn').classList.toggle('hidden',!isError||!currentReceiptFile);$('changeScanBtn').classList.toggle('hidden',!isError);}
  function scoreReceiptRead(rows,text){
    if(!rows.length)return 0;
    const distinct=new Set(rows.map(i=>i.name.toLowerCase().replace(/\s+/g,' ').trim())).size;
    const content=String(text).split(/\r?\n/).filter(line=>/[\d٠-٩]/.test(line)).length;
    const plausible=rows.filter(i=>i.price>=2&&i.price<=25000).length;
    let score=distinct*4+plausible*2+Math.min(content,12);
    const printedTotal=extractReceiptTotal(text);
    if(printedTotal>0){const subtotal=rows.reduce((n,i)=>n+i.price*i.qty,0),error=Math.abs(subtotal-printedTotal)/printedTotal;score+=error<=.03?30:error<=.1?12:-Math.min(25,error*35);}
    return score;
  }
  function extractReceiptTotal(text){
    const lines=western(text).replace(/[٬،]/g,',').replace(/٫/g,'.').split(/\r?\n/);
    const subtotals=[],totals=[];
    for(const raw of lines){
      const line=raw.replace(/\s+/g,' ').trim();
      if(!/(total|الإجمالي|الاجمالي|اجمالي|الاجمالى|المجموع|الصافي|صافى)/i.test(line)||/tax|vat|delivery|service|ضريبة|خدمة|توصيل/i.test(line))continue;
      const values=line.match(/\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,7}(?:[.,]\d{1,2})?/g)||[];
      const amount=receiptNumber(values.at(-1));if(!amount)continue;
      if(/sub\s*total|subtotal|قبل الضريبة|قيمة الأصناف/i.test(line))subtotals.push(amount);else totals.push(amount);
    }
    return subtotals[0]||totals.at(-1)||0;
  }
  async function prepareReceiptImages(file){
    let image;
    if(window.createImageBitmap)image=await createImageBitmap(file);
    else image=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve({width:img.naturalWidth,height:img.naturalHeight,close:()=>URL.revokeObjectURL(img.src),source:img});img.onerror=reject;img.src=URL.createObjectURL(file);});
    const scale=Math.min(2.2,2600/Math.max(image.width,image.height));
    const original=document.createElement('canvas');original.width=Math.max(1,Math.round(image.width*scale));original.height=Math.max(1,Math.round(image.height*scale));
    const originalCtx=original.getContext('2d');originalCtx.fillStyle='#fff';originalCtx.fillRect(0,0,original.width,original.height);originalCtx.drawImage(image.source||image,0,0,original.width,original.height);image.close?.();
    const canvas=document.createElement('canvas');canvas.width=original.width;canvas.height=original.height;const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(original,0,0);
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height),d=pixels.data;
    for(let i=0;i<d.length;i+=4){const gray=.299*d[i]+.587*d[i+1]+.114*d[i+2];const contrast=Math.max(0,Math.min(255,(gray-128)*1.45+128));d[i]=d[i+1]=d[i+2]=contrast;}
    ctx.putImageData(pixels,0,0);
    const binary=document.createElement('canvas');binary.width=canvas.width;binary.height=canvas.height;binary.getContext('2d').drawImage(canvas,0,0);
    const thresholdPixels=binary.getContext('2d',{willReadFrequently:true}).getImageData(0,0,binary.width,binary.height),values=thresholdPixels.data;
    for(let i=0;i<values.length;i+=4){const v=values[i];const bw=v>172?255:0;values[i]=values[i+1]=values[i+2]=bw;}
    binary.getContext('2d').putImageData(thresholdPixels,0,0);
    return {original,gray:canvas,binary};
  }
  function acceptFile(file){if(!file)return;if(!file.type.startsWith('image/'))return showToast('اختار صورة بصيغة JPG أو PNG.');$('deliveryInput').value='0';$('serviceInput').value='0';$('taxInput').value='0';setAutomaticDiscount(null,0);renderSummary();currentReceiptFile=file;if(imageUrl)URL.revokeObjectURL(imageUrl);imageUrl=URL.createObjectURL(file);$('receiptImage').src=imageUrl;$('fileName').textContent=file.name||'صورة الفاتورة';$('uploadEmpty').classList.add('hidden');$('uploadPreview').classList.remove('hidden');runOcr(file);}

  $('addItemBtn').addEventListener('click',()=>addItem());
  $('addPersonBtn').addEventListener('click',addPerson);
  $('personInput').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();addPerson();}});
  $('itemsBody').addEventListener('input',e=>{const tr=e.target.closest('tr'),field=e.target.dataset.field;if(!tr||!field)return;const item=items.find(i=>i.id===Number(tr.dataset.id));if(!item)return;item[field]=field==='name'?e.target.value:Math.max(0,Number(e.target.value)||0);if(field==='qty'&&item.orders){let left=Math.max(0,Math.floor(item.qty));people.forEach(p=>{const keep=Math.min(orderedQty(item,p.id),left);item.orders[p.id]=keep;left-=keep;});}renderSummary();if(mode==='items')renderAssignment();});
  $('itemsBody').addEventListener('click',e=>{const b=e.target.closest('.delete-item');if(!b)return;const id=Number(b.closest('tr').dataset.id);items=items.filter(i=>i.id!==id);render();});
  $('peopleList').addEventListener('click',e=>{const b=e.target.closest('.remove-person');if(!b)return;const id=Number(b.dataset.person);people=people.filter(p=>p.id!==id);items.forEach(i=>{if(i.orders)delete i.orders[id];});render();});
  $('assignmentsList').addEventListener('click',e=>{const button=e.target.closest('button[data-adjust]');if(!button)return;const item=items.find(i=>i.id===Number(button.dataset.item));if(!item)return;item.orders ||= {};const personId=Number(button.dataset.person),current=orderedQty(item,personId),delta=Number(button.dataset.adjust);item.orders[personId]=Math.max(0,Math.min(current+delta,Math.floor(item.qty),current+Math.max(0,Math.floor(item.qty)-itemOrderedQty(item))));render();});
  $('assignmentsList').addEventListener('change',e=>{if(!e.target.matches('input[data-qty-item]'))return;const item=items.find(i=>i.id===Number(e.target.dataset.qtyItem));if(!item)return;item.orders ||= {};const personId=Number(e.target.dataset.person),current=orderedQty(item,personId),otherTotal=itemOrderedQty(item)-current,requested=Math.max(0,Math.floor(Number(e.target.value)||0)),allowed=Math.max(0,Math.floor(item.qty)-otherTotal);item.orders[personId]=Math.min(requested,allowed);if(requested>allowed)showToast(`المتاح من الصنف ده ${allowed.toLocaleString('ar-EG')} قطعة.`);render();});
  $('equalMode').addEventListener('click',()=>setMode('equal'));$('itemsMode').addEventListener('click',()=>setMode('items'));$('tipSwitch').addEventListener('click',()=>{setMode('items');$('splitHeading').scrollIntoView({behavior:'smooth',block:'center'});});
  $('deliveryInput').addEventListener('input',renderSummary);$('serviceInput').addEventListener('input',renderSummary);$('taxInput').addEventListener('input',renderSummary);$('discountInput').addEventListener('input',()=>{if($('discountType').value==='auto'&&$('discountInput').value!=='')$('discountType').value=automaticDiscountType;syncDiscountControl();renderSummary();});$('discountInput').addEventListener('change',()=>{if(effectiveDiscountType()==='percent'&&discountRate()>100)$('discountInput').value='100';renderSummary();});$('discountType').addEventListener('change',()=>{if($('discountType').value==='auto')$('discountInput').value=automaticDiscountValue?automaticDiscountValue.toFixed(2):'0';syncDiscountControl();renderSummary();});syncDiscountControl();
  document.addEventListener('focusin',event=>{const input=event.target;if(!input.matches('input[type="number"]'))return;if(input.value!==''&&Number(input.value)===0){input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));}else if(input.value!==''&&typeof input.select==='function')input.select();});
  $('fileInput').addEventListener('change',e=>acceptFile(e.target.files[0]));$('chooseBtn').addEventListener('click',e=>{e.stopPropagation();openPicker(false)});$('cameraBtn').addEventListener('click',e=>{e.stopPropagation();openCamera()});$('changeImage').addEventListener('click',e=>{e.stopPropagation();openPicker(false)});$('uploadZone').addEventListener('click',e=>{if(e.target.closest('button'))return;openPicker(false)});$('uploadZone').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openPicker(false);}});
  $('capturePhotoBtn').addEventListener('click',captureCameraPhoto);$('cameraModal').addEventListener('click',e=>{if(e.target.closest('[data-close-camera]'))closeCamera();});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('cameraModal').classList.contains('hidden'))closeCamera();});window.addEventListener('pagehide',()=>closeCamera(false));
  $('retryScanBtn').addEventListener('click',()=>{if(currentReceiptFile)runOcr(currentReceiptFile);});$('changeScanBtn').addEventListener('click',()=>openPicker(false));
  ['dragenter','dragover'].forEach(type=>$('uploadZone').addEventListener(type,e=>{e.preventDefault();$('uploadZone').classList.add('drag');}));['dragleave','drop'].forEach(type=>$('uploadZone').addEventListener(type,e=>{e.preventDefault();$('uploadZone').classList.remove('drag');}));$('uploadZone').addEventListener('drop',e=>acceptFile(e.dataTransfer.files[0]));
  $('resetBtn').addEventListener('click',reset);$('newBillBtn').addEventListener('click',reset);
  $('themeBtn').addEventListener('click',()=>{const dark=document.documentElement.dataset.theme!=='dark';document.documentElement.dataset.theme=dark?'dark':'light';localStorage.setItem('fawartna-theme',dark?'dark':'light');$('themeBtn').textContent=dark?'☀':'☾';$('themeBtn').title=dark?'تفعيل الوضع الفاتح':'تفعيل الوضع الداكن';$('themeBtn').setAttribute('aria-label',$('themeBtn').title);document.querySelector('meta[name="theme-color"]').content=dark?'#17201c':'#f6f8f5';});
  if(savedTheme==='dark'){$('themeBtn').textContent='☀';$('themeBtn').title='تفعيل الوضع الفاتح';$('themeBtn').setAttribute('aria-label','تفعيل الوضع الفاتح');document.querySelector('meta[name="theme-color"]').content='#17201c';}
  $('shareBtn').addEventListener('click',async()=>{if(!people.length)return showToast('ضيف أصحابك عشان تبعت الحساب.');if(mode==='items'&&items.some(i=>itemOrderedQty(i)<Math.max(0,Math.floor(Number(i.qty)||0))))return showToast('وزّع كل قطع الأصناف الأول عشان الحساب يكتمل.');const alloc=allocations();const lines=['🧾 قسمة الفاتورة من فاتورتنا',`إجمالي اللمة: ${money(total())}`,'',...people.map(p=>`• ${p.name}: ${money((alloc.get(p.id)||0)/100)}`),'','اتقسمت بالعدل 💚'];const message=lines.join('\n');try{if(navigator.share)await navigator.share({title:'قسمة الفاتورة — فاتورتنا',text:message});else if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(message);showToast('نسخنا الحساب — ابعته للصحاب!');}else{window.prompt('انسخ الحساب وابعته للصحاب:',message);}}catch(e){if(e.name!=='AbortError')showToast('حاول تاني بعد شوية.');}});
  render();
})();
