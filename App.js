import React,{useEffect,useState} from 'react';
import {
SafeAreaView,ScrollView,View,Text,TextInput,TouchableOpacity,Image,
Alert,ActivityIndicator,StyleSheet,Linking
} from 'react-native';
import {createClient} from '@supabase/supabase-js';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';

Notifications.setNotificationHandler({
handleNotification:async()=>({
shouldShowBanner:true,
shouldShowList:true,
shouldPlaySound:true,
shouldSetBadge:false
})
});

const db=createClient(
'https://scnebeuxsjxcymzzfeul.supabase.co',
'sb_publishable_5ffyKJpHI-U7RV0VvVPkLw_GFxQkN49'
);

const STATUS={
pending:'قيد الانتظار',
confirmed:'تم التأكيد',
completed:'مكتمل',
cancelled:'ملغي'
};

const money=n=>Number(n||0).toFixed(2)+' ريال';

export default function App(){
const [session,setSession]=useState(null);
const [starting,setStarting]=useState(true);
const [email,setEmail]=useState('');
const [password,setPassword]=useState('');
const [fullName,setFullName]=useState('');
const [phone,setPhone]=useState('');
const [register,setRegister]=useState(false);
const [busy,setBusy]=useState(false);

const [profile,setProfile]=useState(null);
const [admin,setAdmin]=useState(false);
const [page,setPage]=useState('home');

const [categories,setCategories]=useState([]);
const [products,setProducts]=useState([]);
const [variants,setVariants]=useState([]);
const [category,setCategory]=useState('all');
const [searchText,setSearchText]=useState('');
const [favorites,setFavorites]=useState([]);

const [cart,setCart]=useState([]);
const [redeem,setRedeem]=useState(false);
const [orders,setOrders]=useState([]);
const [adminOrders,setAdminOrders]=useState([]);
const [paymentId,setPaymentId]=useState(null);
const [customerNote,setCustomerNote]=useState('');
const [notifications,setNotifications]=useState([]);
const [unreadNotifications,setUnreadNotifications]=useState(0);

useEffect(()=>{
let mounted=true;
db.auth.getSession().then(({data})=>{
if(mounted){
setSession(data.session);
setStarting(false);
}
});
const {data}=db.auth.onAuthStateChange((e,v)=>setSession(v));
return()=>{
mounted=false;
data.subscription.unsubscribe();
};
},[]);

useEffect(()=>{
if(session?.user){
loadProfile();
loadMenu();
loadOrders();
}else{
setProfile(null);
setAdmin(false);
}
},[session?.user?.id]);

useEffect(()=>{
const userId=session?.user?.id;
if(!userId||!admin)return;
const channel=db.channel('admin-new-orders-'+userId)
.on('postgres_changes',{event:'INSERT',schema:'public',table:'orders'},async payload=>{
const order=payload.new||{};
const note={id:String(order.id||Date.now()),title:'طلب جديد وصل! 🎉',body:'وصلك طلب جديد من أحد العملاء.',created_at:new Date().toISOString(),read:false};
setNotifications(old=>[note,...old].slice(0,50));
setUnreadNotifications(n=>n+1);
try{await Notifications.scheduleNotificationAsync({content:{title:note.title,body:note.body,sound:true,data:{page:'admin',orderId:order.id}},trigger:null});}catch(e){console.warn('تعذر عرض إشعار الطلب:',e?.message||e);}
await loadAdminOrders();
})
.subscribe();
return()=>{db.removeChannel(channel);};
},[session?.user?.id,admin]);

useEffect(()=>{
const subscription=Notifications.addNotificationResponseReceivedListener(response=>{
const data=response.notification.request.content.data||{};
if(data.page==='admin'&&admin){setPage('admin');loadAdminOrders();}
});
return()=>subscription.remove();
},[admin]);

useEffect(()=>{
const userId=session?.user?.id;
if(!userId)return;
const channel=db.channel('profile-points-'+userId)
.on('postgres_changes',{event:'UPDATE',schema:'public',table:'profiles',filter:'id=eq.'+userId},payload=>{
if(payload.new)setProfile(old=>({...old,...payload.new}));
})
.subscribe();
return()=>{db.removeChannel(channel);};
},[session?.user?.id]);

// متابعة حالة الطلب لحظيًا أثناء استخدام التطبيق
useEffect(()=>{
const userId=session?.user?.id;
if(!userId)return;
const channel=db.channel('customer-orders-'+userId)
.on('postgres_changes',{event:'UPDATE',schema:'public',table:'orders',filter:'customer_id=eq.'+userId},async payload=>{
const updated=payload.new;
if(!updated?.id)return;
setOrders(old=>old.map(o=>o.id===updated.id?{...o,...updated}:o));
const previous=orders.find(o=>o.id===updated.id);
if(previous&&previous.status!==updated.status){
const note={id:String(updated.id)+'-'+updated.status,title:'تحديث طلبك 🍽️',body:'حالة طلبك الآن: '+(STATUS[updated.status]||updated.status),created_at:new Date().toISOString(),read:false};
setNotifications(old=>[note,...old.filter(n=>n.id!==note.id)].slice(0,50));
setUnreadNotifications(n=>n+1);
try{
await Notifications.scheduleNotificationAsync({content:{title:'تحديث طلبك 🍽️',body:'حالة طلبك الآن: '+(STATUS[updated.status]||updated.status),sound:true},trigger:null});
}catch(e){console.warn('تعذر عرض إشعار الحالة:',e?.message||e);}
}
})
.subscribe();
return()=>{db.removeChannel(channel);};
},[session?.user?.id,orders]);

async function registerAdminPushToken(userId){
if(!Device.isDevice)return;
try{
await Notifications.setNotificationChannelAsync('orders',{
name:'طلبات جديدة',
importance:Notifications.AndroidImportance.MAX,
vibrationPattern:[0,250,250,250],
lightColor:'#85451f'
});
let permission=await Notifications.getPermissionsAsync();
if(permission.status!=='granted'){
permission=await Notifications.requestPermissionsAsync();
}
if(permission.status!=='granted')return;
const tokenResult=await Notifications.getExpoPushTokenAsync({
projectId:'04248714-4602-410b-b86e-d6f6326d32ec'
});
const {error}=await db.from('admin_push_tokens').upsert({
user_id:userId,
expo_push_token:tokenResult.data,
updated_at:new Date().toISOString()
},{onConflict:'user_id'});
if(error)console.warn('تعذر حفظ رمز الإشعارات:',error.message);
}catch(error){
console.warn('تعذر تسجيل إشعارات الإدارة:',error?.message||error);
}
}

async function loadProfile(){
if(!session?.user?.id)return;
const {data,error}=await db.from('profiles')
.select('id,full_name,phone,points')
.eq('id',session.user.id).maybeSingle();

if(error)Alert.alert('الحساب',error.message);
else setProfile(data);

const r=await db.rpc('is_app_admin');
const isAdmin=!r.error&&!!r.data;
setAdmin(isAdmin);
if(isAdmin){
await registerAdminPushToken(session.user.id);
await loadAdminOrders();
}
}

async function loadMenu(){
const [c,p,v]=await Promise.all([
db.from('categories').select('*').eq('is_active',true).order('sort_order'),
db.from('products').select('*').eq('is_available',true).order('sort_order'),
db.from('product_variants').select('*').eq('is_available',true).order('sort_order')
]);
if(c.error)Alert.alert('الأقسام',c.error.message);
if(p.error)Alert.alert('المنتجات',p.error.message);
if(v.error)Alert.alert('الأحجام',v.error.message);
setCategories(c.data||[]);
setProducts(p.data||[]);
setVariants(v.data||[]);
}

async function loadOrders(){
if(!session?.user?.id)return;
const {data,error}=await db.from('orders').select('*')
.eq('customer_id',session.user.id)
.order('pending',{ascending:false});
if(error)Alert.alert('الطلبات',error.message);
else {
setOrders(data||[]);
setNotifications((data||[]).map(o=>({id:String(o.id),title:'تحديث طلبك: '+(STATUS[o.status]||o.status),body:'طلبك رقم '+String(o.id).slice(0,8),created_at:o.pending||new Date().toISOString(),read:true})));
}
}

async function loadAdminOrders(){
setBusy(true);
const {data,error}=await db.rpc('admin_list_orders_with_note');
setBusy(false);
if(error)Alert.alert('الإدارة',error.message);
else {
const rows=Array.isArray(data)?data:[];
setAdminOrders(rows);
const history=rows.map(o=>({id:String(o.order_id||o.id),title:'طلب عميل / '+(STATUS[o.status]||o.status),body:'طلب رقم '+String(o.order_id||o.id).slice(0,8)+' • '+money(o.total_amount),created_at:o.order_date||new Date().toISOString(),read:true}));
setNotifications(old=>{
const unread=old.filter(n=>!n.read);
const merged=[...unread,...history.filter(h=>!unread.some(n=>n.id===h.id))];
return merged.slice(0,50);
});
}
}

async function authenticate(){
if(!email.trim()||!password)
return Alert.alert('تنبيه','اكتب البريد الإلكتروني وكلمة المرور');
if(register&&!fullName.trim())
return Alert.alert('تنبيه','اكتب الاسم بالكامل');

setBusy(true);
let r;
if(register){
r=await db.auth.signUp({
email:email.trim(),
password,
options:{
data:{
full_name:fullName.trim(),
phone:phone.trim()
},
emailRedirectTo:'https://feteerak-meshaltet-app.netlify.app'
}
});
}else{
r=await db.auth.signInWithPassword({
email:email.trim(),password
});
}
setBusy(false);

if(r.error)Alert.alert('خطأ',r.error.message);
else if(register&&!r.data.session)
Alert.alert('تم التسجيل','راجع بريدك الإلكتروني لتأكيد الحساب.');
else Alert.alert('تم','تمت العملية بنجاح.');
}

async function logout(){
await db.auth.signOut();
setCart([]);
setPage('home');
}

function toggleFavorite(id){
setFavorites(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id]);
}

function addProduct(p,v){
const key=p.id+':'+(v?.id||'base');
setCart(old=>{
const f=old.find(x=>x.key===key);
if(f)return old.map(x=>x.key===key?
{...x,quantity:x.quantity+1}:x);
return [...old,{
key,
product_id:p.id,
variant_id:v?.id||null,
name:p.name,
variant_name:v?.name||'',
unit_price:Number(v?.price??p.price),
quantity:1
}];
});
Alert.alert('تم','تمت إضافة المنتج للسلة');
}

function reorderOrder(o){
const raw=Array.isArray(o.items)?o.items:[];
if(!raw.length)return Alert.alert('تعذر إعادة الطلب','تفاصيل الأصناف غير متاحة في هذا الطلب.');
const rebuilt=[];
for(const item of raw){
const pid=item.product_id||item.id;
const product=products.find(p=>p.id===pid);
if(!product)continue;
const variant=item.variant_id?variants.find(v=>v.id===item.variant_id):null;
const qty=Math.max(1,Number(item.quantity||1));
rebuilt.push({key:product.id+':'+(variant?.id||'base'),product_id:product.id,variant_id:variant?.id||null,name:product.name,variant_name:variant?.name||'',unit_price:Number(variant?.price??product.price),quantity:qty});
}
if(!rebuilt.length)return Alert.alert('تعذر إعادة الطلب','بعض المنتجات لم تعد متاحة في المنيو.');
setCart(rebuilt);
setPage('cart');
Alert.alert('تم','أضفنا الأصناف المتاحة إلى السلة، راجعها قبل التأكيد.');
}

function changeQuantity(key,n){
setCart(old=>old.map(x=>x.key===key?
{...x,quantity:x.quantity+n}:x)
.filter(x=>x.quantity>0));
}

const subtotal=cart.reduce((a,x)=>a+x.unit_price*x.quantity,0);
const canRedeem=Number(profile?.points||0)>=500&&subtotal>=25;
const discount=redeem&&canRedeem?25:0;
const total=Math.max(0,subtotal-discount);

async function submitOrder(){
if(!cart.length)return Alert.alert('تنبيه','السلة فارغة');
if(redeem&&!canRedeem)
return Alert.alert('المكافأة','تحتاج 500 نقطة وإجمالي 25 ريال على الأقل');

setBusy(true);
const {data,error}=await db.rpc('create_customer_order_with_reward_and_note',{
p_items:cart.map(x=>({
product_id:x.product_id,
variant_id:x.variant_id,
quantity:x.quantity
})),
p_redeem_reward:!!redeem,
p_customer_note:customerNote.trim()||null
});
setBusy(false);

if(error)return Alert.alert('تعذر إنشاء الطلب',error.message);

const r=Array.isArray(data)?data[0]:data;
setCart([]);
setRedeem(false);
setCustomerNote('');
await loadProfile();
await loadOrders();

Alert.alert(
'تم إرسال الطلب',
'رقم الطلب: '+(r?.order_id||'تم الإنشاء')+
'\nالإجمالي: '+money(r?.total_amount??total)
);
setPage('orders');
}

async function updateStatus(o,st){
const id=o.order_id||o.id;
if(!id)return;

setBusy(true);
const {data,error}=await db.rpc('admin_update_order_status',{
p_order_id:id,
p_new_status:st
});
setBusy(false);

if(error)Alert.alert('خطأ',error.message);
else if(data===false)Alert.alert('تنبيه','لم يتم تغيير الحالة');
else{
await loadAdminOrders();
Alert.alert('تم','تم تحديث حالة الطلب');
}
}

async function executePayment(o){
const id=o.order_id||o.id;
if(!id)return Alert.alert('خطأ','رقم الطلب غير موجود');
if(o.status!=='completed')
return Alert.alert('تنبيه','يجب أن يكون الطلب مكتملًا أولًا');
if(o.payment_status==='paid'){
setPaymentId(null);
return Alert.alert('تنبيه','هذا الطلب مدفوع بالفعل');
}

setBusy(true);
const {data,error}=await db.rpc('admin_confirm_order_payment',{
p_order_id:id
});
setBusy(false);

if(error)return Alert.alert('تعذر تأكيد الدفع',error.message);
if(data===false)return Alert.alert('تنبيه','لم يتم تأكيد الدفع');

setPaymentId(null);
await loadAdminOrders();
await loadOrders();
await loadProfile();

Alert.alert('تم بنجاح','تم تأكيد استلام المبلغ. تم تحديث النقاط تلقائيًا.');
}

function productCard(p){
const opts=variants.filter(v=>v.product_id===p.id);
const favorite=favorites.includes(p.id);
const productName=String(p.name||'');
const foodImage=/بيتزا|pizza/i.test(productName)?'https://images.unsplash.com/photo-1579751626657-72bc17010498?w=900&auto=format&fit=crop&q=80':
/كريب|crepe/i.test(productName)?'https://images.unsplash.com/photo-1519676867240-f03562e64548?w=900&auto=format&fit=crop&q=80':
/عصير|مشروب|قهوة|شاي/i.test(productName)?'https://images.unsplash.com/photo-1544145945-f90425340c7e?w=900&auto=format&fit=crop&q=80':
/برجر|burger|ساندوتش/i.test(productName)?'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=900&auto=format&fit=crop&q=80':
/فطير|مشلتت|عسل|قشطة|حلو/i.test(productName)?'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=900&auto=format&fit=crop&q=80':
'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=900&auto=format&fit=crop&q=80';
return(
<View key={p.id} style={s.productCard}>
<Image source={{uri:foodImage}} style={s.productImage}/>
<View style={s.productTop}>
<Text style={s.product}>{p.name}</Text>
<View style={s.productActions}>
<TouchableOpacity onPress={()=>toggleFavorite(p.id)} style={s.favoriteButton}><Text style={s.favoriteIcon}>{favorite?'♥':'♡'}</Text></TouchableOpacity>
<Text style={s.productIcon}>🥘</Text>
</View>
</View>
{!!p.description&&<Text style={s.muted}>{p.description}</Text>}
{opts.length?
opts.map(v=>(
<View key={v.id} style={s.priceRow}>
<View>
<Text style={s.variant}>{v.name}</Text>
<Text style={s.price}>{money(v.price)}</Text>
</View>
<TouchableOpacity style={s.addButton}
onPress={()=>addProduct(p,v)}>
<Text style={s.white}>+ أضف</Text>
</TouchableOpacity>
</View>
)):
<View style={s.priceRow}>
<Text style={s.price}>{money(p.price)}</Text>
<TouchableOpacity style={s.addButton}
onPress={()=>addProduct(p,null)}>
<Text style={s.white}>+ أضف للسلة</Text>
</TouchableOpacity>
</View>
}
</View>
);
}

function orderCard(o,isAdmin=false){
const id=o.order_id||o.id;
const confirming=paymentId===String(id);

return(
<View key={String(id)} style={s.orderCard}>
<View style={s.orderHead}>
<Text style={s.orderNumber}>طلب #{String(id).slice(0,8)}</Text>
<Text style={s.orderIcon}>🧾</Text>
</View>

{isAdmin&&
<Text style={s.muted}>العميل: {o.customer_name||o.customer_id||''}</Text>}
{isAdmin&&o.customer_phone&&
<Text style={s.muted}>الجوال: {o.customer_phone}</Text>}
{isAdmin&&!!o.customer_note&&
<View style={s.customerNoteBox}><Text style={s.sectionLabel}>ملاحظة العميل</Text><Text style={s.muted}>{o.customer_note}</Text></View>}

<View style={s.orderLine}>
<Text style={s.muted}>الإجمالي</Text>
<Text style={s.price}>{money(o.total_amount)}</Text>
</View>
<View style={s.orderLine}>
<Text style={s.muted}>حالة الطلب</Text>
<Text style={s.status}>{STATUS[o.status]||o.status}</Text>
</View>
<View style={s.orderLine}>
<Text style={s.muted}>حالة الدفع</Text>
<Text style={o.payment_status==='paid'?s.paid:s.unpaid}>
{o.payment_status==='paid'?'مدفوع':'غير مدفوع'}
</Text>
</View>

{Number(o.discount_amount||0)>0&&
<Text style={s.discountText}>
الخصم: {money(o.discount_amount)} - {o.redeemed_points} نقطة
</Text>}

{!isAdmin&&<View style={s.trackingBox}>
<Text style={s.sectionLabel}>متابعة طلبك</Text>
<View style={s.trackingSteps}>
{['pending','confirmed','completed'].map((step,index)=>{
const current=['pending','confirmed','completed'].indexOf(o.status);
const active=o.status==='cancelled'?false:index<=current;
return <View key={step} style={s.trackingStep}>
<View style={[s.trackingDot,active&&s.trackingDotActive]}/>
<Text style={[s.trackingText,active&&s.trackingTextActive]}>{STATUS[step]}</Text>
</View>;
})}
</View>
{o.status==='cancelled'&&<Text style={s.cancelledText}>تم إلغاء هذا الطلب.</Text>}
</View>}
{!isAdmin&&Array.isArray(o.items)&&o.items.length>0&&
<TouchableOpacity style={s.reorderButton} onPress={()=>reorderOrder(o)}>
<Text style={s.white}>إعادة طلب نفس الأصناف</Text>
</TouchableOpacity>}

{isAdmin&&
<View style={s.adminActions}>
<Text style={s.sectionLabel}>تحديث حالة الطلب</Text>
<View style={s.wrap}>
{Object.keys(STATUS).map(st=>(
<TouchableOpacity key={st}
style={[s.statusButton,o.status===st&&s.statusSelected]}
disabled={busy||o.status===st}
onPress={()=>updateStatus(o,st)}>
<Text style={s.white}>{STATUS[st]}</Text>
</TouchableOpacity>
))}
</View>
</View>}

{isAdmin&&o.status==='completed'&&o.payment_status!=='paid'&&
<View style={s.confirmBox}>
{!confirming?
<TouchableOpacity style={s.pay}
disabled={busy}
onPress={()=>setPaymentId(String(id))}>
<Text style={s.white}>تأكيد استلام المبلغ</Text>
</TouchableOpacity>:
<>
<Text style={s.confirmTitle}>هل استلمت المبلغ فعليًا من العميل؟</Text>
<View style={s.wrap}>
<TouchableOpacity style={s.cancel}
onPress={()=>setPaymentId(null)}>
<Text style={s.white}>رجوع</Text>
</TouchableOpacity>
<TouchableOpacity style={s.pay}
disabled={busy}
onPress={()=>executePayment(o)}>
{busy?<ActivityIndicator color="#fff"/>:
<Text style={s.white}>تأكيد استلام المبلغ</Text>}
</TouchableOpacity>
</View>
</>}
</View>}
</View>
);
}

if(starting){
return(
<SafeAreaView style={[s.center,{backgroundColor:'#3b2118'}]}>
<Image source={{uri:'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=1200&auto=format&fit=crop&q=85'}} style={{width:'88%',height:300,borderRadius:28,marginBottom:22}} resizeMode="cover"/>
<Text style={{fontSize:30,fontWeight:'900',color:'#f4d28a'}}>فطيرك مشلتت</Text>
<Text style={{fontSize:15,color:'#f7ead6',marginTop:8}}>طعم أصيل… ومذاق يستاهل التجربة</Text>
<ActivityIndicator size="large" color="#d9a441" style={{marginTop:24}}/>
<Text style={{color:'#f7ead6',marginTop:10}}>جاري تجهيز التطبيق...</Text>
</SafeAreaView>
);
}

if(!session){
return(
<SafeAreaView style={s.safe}>
<ScrollView contentContainerStyle={s.auth}>
<View style={s.authLogo}>
<Image source={{uri:'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=700&auto=format&fit=crop&q=85'}} style={{width:150,height:115,borderRadius:20,marginBottom:12}} resizeMode="cover"/>
<Text style={[s.logo,{color:'#85451f'}]}>فطيرك مشلتت</Text>
<Text style={[s.tagline,{color:'#9b7656'}]}>طعم أصيل… ومذاق يستاهل التجربة ❤️</Text>
</View>
<View style={s.authCard}>
<Text style={s.authTitle}>{register?'إنشاء حساب جديد':'أهلاً بك من جديد'}</Text>
<Text style={s.muted}>اطلب واستمتع بمكافآتك</Text>

{register&&<>
<TextInput style={s.input} placeholder="الاسم بالكامل"
value={fullName} onChangeText={setFullName}/>
<TextInput style={s.input} placeholder="رقم الجوال"
value={phone} onChangeText={setPhone}
keyboardType="phone-pad"/>
</>}

<TextInput style={s.input} placeholder="البريد الإلكتروني"
value={email} onChangeText={setEmail}
autoCapitalize="none" keyboardType="email-address"/>
<TextInput style={s.input} placeholder="كلمة المرور"
value={password} onChangeText={setPassword}
secureTextEntry/>

<TouchableOpacity style={s.mainButton}
onPress={authenticate} disabled={busy}>
{busy?<ActivityIndicator color="#fff"/>:
<Text style={s.white}>{register?'إنشاء حساب':'تسجيل الدخول'}</Text>}
</TouchableOpacity>

<TouchableOpacity onPress={()=>setRegister(!register)}>
<Text style={s.link}>
{register?'لدي حساب بالفعل':'إنشاء حساب جديد'}
</Text>
</TouchableOpacity>
</View>
</ScrollView>
</SafeAreaView>
);
}

const visibleProducts=products.filter(p=>(category==='all'||p.category_id===category)&&(!searchText.trim()||String(p.name||'').toLowerCase().includes(searchText.trim().toLowerCase())));

return(
<SafeAreaView style={s.safe}>
<View style={s.header}>
<View>
<Text style={s.logo}>فطيرك مشلتت</Text>
<Text style={s.tagline}>أهلاً بيك ❤️</Text>
</View>
<View style={s.headerActions}>
<TouchableOpacity style={s.bellButton} onPress={()=>{setPage('notifications');setUnreadNotifications(0);setNotifications(old=>old.map(n=>({...n,read:true})));}}>
<Text style={s.bellIcon}>🔔</Text>
{unreadNotifications>0&&<View style={s.bellBadge}><Text style={s.bellBadgeText}>{Math.min(99,unreadNotifications)}</Text></View>}
</TouchableOpacity>
<View style={s.pointsBox}>
<Text style={s.points}>{Number(profile?.points||0)}</Text>
<Text style={s.pointsLabel}>نقطة</Text>
</View>
</View>
</View>

<ScrollView horizontal showsHorizontalScrollIndicator={false}
style={s.nav}>
{[
['home','الرئيسية'],
['menu','المنيو'],
['cart','السلة'],
['rewards','المكافآت'],
['orders','طلباتي'],
['favorites','المفضلة'],
['offers','العروض'],
['notifications','الإشعارات']
].concat(admin?[['admin','الإدارة']]:[]).map(x=>(
<TouchableOpacity key={x[0]}
style={[s.navItem,page===x[0]&&s.active]}
onPress={()=>{
setPage(x[0]);
if(x[0]==='admin')loadAdminOrders();
}}>
<Text style={[s.navText,page===x[0]&&s.activeText]}>{x[1]}</Text>
</TouchableOpacity>
))}
</ScrollView>

<ScrollView contentContainerStyle={s.content}
showsVerticalScrollIndicator={false}>

{page==='home'&&
<>
<View style={s.heroCard}>
<Image source={{uri:'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=1200&auto=format&fit=crop&q=85'}} style={s.heroImage}/>
<View style={s.heroOverlay}>
<Text style={s.heroSmall}>أهلاً بك في عالم الطعم الأصيل</Text>
<Text style={s.heroTitle}>فطيرك مشلتت</Text>
<Text style={s.heroText}>اختار فطيرك المفضل واطلبه بسهولة</Text>
<TouchableOpacity style={s.heroButton} onPress={()=>setPage('menu')}>
<Text style={s.heroButtonText}>ابدأ الطلب الآن ←</Text>
</TouchableOpacity>
</View>
</View>

<View style={s.homeSectionHead}>
<View><Text style={s.homeSectionTitle}>أقسام المنيو</Text><Text style={s.homeSectionSub}>اختار القسم اللي على مزاجك</Text></View>
<TouchableOpacity onPress={()=>setPage('menu')}><Text style={s.link}>عرض الكل ←</Text></TouchableOpacity>
</View>
<View style={s.categoryGrid}>
{[
{key:'فطير إسكندراني',icon:'🥙',tone:'#f5e5d1',image:{uri:'https://images.unsplash.com/photo-1579751626657-72bc17010498?w=700&auto=format&fit=crop&q=85'}},
{key:'فطير شرقي',icon:'🫓',tone:'#f1dfcb',image:{uri:'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=700&auto=format&fit=crop&q=85'}},
{key:'فطير حلو',icon:'🍯',tone:'#f7e8c9',image:{uri:'https://images.unsplash.com/photo-1555507036-ab1f4038808a?w=700&auto=format&fit=crop&q=85'}},
{key:'مشلتت',icon:'🧈',tone:'#eee0ce',image:{uri:'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=700&auto=format&fit=crop&q=85'}},
{key:'بيتزا',icon:'🍕',tone:'#f5dfd8',image:{uri:'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=600&q=80'}}
].map((item,index)=>{
const found=categories.find(x=>String(x.name||'').includes(item.key)||item.key.includes(String(x.name||'')));
return <TouchableOpacity key={item.key} style={[s.categoryTile,{backgroundColor:item.tone}]} onPress={()=>{setCategory(found?.id||'all');setPage('menu');}}>
<Image source={item.image} style={s.categoryImage} resizeMode="cover"/><Text style={s.categoryTileTitle}>{item.key}</Text><Text style={s.categoryTileHint}>تصفح الأصناف ←</Text>
</TouchableOpacity>;
})}
</View>
<View style={s.homeSectionHead}><View><Text style={s.homeSectionTitle}>اطلب في خطوات بسيطة</Text><Text style={s.homeSectionSub}>من اختيار الصنف لحد استلام طلبك</Text></View></View>
<View style={s.quickSteps}>
<View style={s.quickStep}><Text style={s.quickStepIcon}>🍽️</Text><Text style={s.quickStepTitle}>اختار أكلك</Text><Text style={s.quickStepSub}>من أقسام المنيو</Text></View>
<View style={s.quickStep}><Text style={s.quickStepIcon}>🛒</Text><Text style={s.quickStepTitle}>راجع السلة</Text><Text style={s.quickStepSub}>وتأكد من طلبك</Text></View>
<View style={s.quickStep}><Text style={s.quickStepIcon}>🎁</Text><Text style={s.quickStepTitle}>اجمع نقاط</Text><Text style={s.quickStepSub}>واستبدل مكافآتك</Text></View>
</View>

<View style={s.infoCard}>
<Text style={s.infoIcon}>🎁</Text>
<View style={{flex:1}}>
<Text style={s.infoTitle}>برنامج المكافآت</Text>
<Text style={s.infoText}>كل ريال تدفعه = نقطة واحدة</Text>
<Text style={s.infoText}>اجمع 500 نقطة واحصل على خصم 25 ريال</Text>
</View>
</View>

<View style={s.infoCard}>
<Text style={s.infoIcon}>🛍️</Text>
<View style={{flex:1}}>
<Text style={s.infoTitle}>استلام من المطعم</Text>
<Text style={s.infoText}>اطلب من التطبيق واستلم طلبك من المطعم.</Text>
</View>
</View>

<TouchableOpacity style={s.socialButton} onPress={()=>Linking.openURL('https://wa.me/966538655462')}>
<Text style={s.white}>تواصل معنا واتساب</Text>
</TouchableOpacity>
<TouchableOpacity style={s.socialButton} onPress={()=>Linking.openURL('https://www.facebook.com/share/1Fe2EuWBYk/')}>
<Text style={s.white}>صفحتنا على فيسبوك</Text>
</TouchableOpacity>
<TouchableOpacity style={s.socialButton} onPress={()=>Linking.openURL('https://maps.app.goo.gl/d8G7tvcafdQpYYHz6')}>
<Text style={s.white}>موقع المطعم على خرائط جوجل</Text>
</TouchableOpacity>
<TouchableOpacity style={s.socialButton} onPress={()=>Linking.openURL('https://www.tiktok.com/@faterkmshaltit')}>
<Text style={s.white}>تابعنا على تيك توك</Text>
</TouchableOpacity>
</>
}

{page==='menu'&&
<>
<View style={s.menuIntro}>
<Text style={s.menuEyebrow}>منيو فطيرك مشلتت</Text>
<Text style={s.heading}>اختار أكلك المفضل 🥘</Text>
<Text style={s.menuSub}>كل الأصناف قدامك، اختار وأضف للسلة بسهولة.</Text>
</View>
<TextInput style={s.searchInput} placeholder="ابحث عن فطير أو بيتزا أو مشروب..." value={searchText} onChangeText={setSearchText}/>
<ScrollView horizontal showsHorizontalScrollIndicator={false}
style={s.categories}>
<TouchableOpacity
style={[s.chip,category==='all'&&s.chipActive]}
onPress={()=>setCategory('all')}>
<Text style={s.chipText}>الكل</Text>
</TouchableOpacity>
{categories.map(c=>(
<TouchableOpacity key={c.id}
style={[s.chip,category===c.id&&s.chipActive]}
onPress={()=>setCategory(c.id)}>
<Text style={s.chipText}>{c.name}</Text>
</TouchableOpacity>
))}
</ScrollView>
<View style={s.productsHeading}><Text style={s.sectionTitle}>الأصناف المتاحة</Text><Text style={s.resultCount}>{visibleProducts.length} صنف</Text></View>
{visibleProducts.length?
visibleProducts.map(productCard):
<Text style={s.empty}>لا توجد منتجات متاحة حاليًا.</Text>}
</>
}

{page==='cart'&&
<>
<Text style={s.heading}>سلة الطلب 🛒</Text>
{cart.length?
cart.map(x=>(
<View key={x.key} style={s.cartCard}>
<Text style={s.product}>{x.name}</Text>
{!!x.variant_name&&<Text style={s.muted}>{x.variant_name}</Text>}
<Text style={s.price}>{money(x.unit_price)} × {x.quantity}</Text>
<View style={s.quantityRow}>
<TouchableOpacity style={s.quantityButton}
onPress={()=>changeQuantity(x.key,1)}>
<Text style={s.white}>+</Text>
</TouchableOpacity>
<Text style={s.quantity}>{x.quantity}</Text>
<TouchableOpacity style={s.quantityButton}
onPress={()=>changeQuantity(x.key,-1)}>
<Text style={s.white}>−</Text>
</TouchableOpacity>
</View>
</View>
)):
<Text style={s.empty}>السلة فارغة. تصفح المنيو وأضف منتجاتك.</Text>
}

<View style={s.totalCard}>
<Text style={s.totalLine}>المجموع: {money(subtotal)}</Text>
<Text style={s.totalLine}>الخصم: {money(discount)}</Text>
<View style={s.totalDivider}/>
<Text style={s.totalFinal}>الإجمالي: {money(total)}</Text>
</View>

{canRedeem&&
<TouchableOpacity
style={[s.rewardButton,redeem&&s.rewardActive]}
onPress={()=>setRedeem(!redeem)}>
<Text style={s.white}>
{redeem?'إلغاء استخدام المكافأة':'استخدم 500 نقطة وخصم 25 ريال'}
</Text>
</TouchableOpacity>
}

<View style={s.noteSection}>
<Text style={s.noteTitle}>📝 ملاحظاتك على الطلب</Text>
<TextInput
style={[s.input,s.noteInput]}
placeholder="اكتب أي إضافات أو تعليمات للمطعم هنا (اختياري)"
placeholderTextColor="#766d65"
value={customerNote}
onChangeText={setCustomerNote}
multiline
maxLength={500}
textAlignVertical="top"
/>
</View>
<Text style={s.pickupNote}>📍 الطلب للاستلام من المطعم</Text>

<TouchableOpacity style={s.mainButton}
onPress={submitOrder}
disabled={busy||!cart.length}>
{busy?<ActivityIndicator color="#fff"/>:
<Text style={s.white}>تأكيد وإرسال الطلب</Text>}
</TouchableOpacity>
</>
}

{page==='notifications'&&
<>
<View style={s.notificationHeadingRow}>
<Text style={s.heading}>الإشعارات</Text>
<TouchableOpacity onPress={()=>{setNotifications(old=>old.map(n=>({...n,read:true})));setUnreadNotifications(0);}}><Text style={s.link}>تحديد الكل كمقروء</Text></TouchableOpacity>
</View>
{notifications.length?notifications.map(n=>(
<TouchableOpacity key={n.id} style={[s.notificationCard,!n.read&&s.notificationUnread]} onPress={()=>{if(admin){setPage('admin');loadAdminOrders();}}}>
<Text style={s.notificationTitle}>{n.title}</Text>
<Text style={s.notificationBody}>{n.body}</Text>
<Text style={s.notificationDate}>{new Date(n.created_at).toLocaleString('ar-SA')}</Text>
</TouchableOpacity>
)):<View style={s.emptyNotification}><Text style={s.empty}>لا توجد إشعارات جديدة حاليًا.</Text><Text style={s.muted}>ستظهر هنا تنبيهات الطلبات وتحديثات حسابك.</Text></View>}
</>
}

{page==='rewards'&&
<View style={s.rewardCard}>
<Text style={s.rewardEmoji}>🎁</Text>
<Text style={s.heading}>مكافآتك</Text>
<Text style={s.bigPoints}>{Number(profile?.points||0)}</Text>
<Text style={s.pointsLabel}>نقطة في رصيدك</Text>
<View style={s.rewardRule}>
<Text style={s.infoTitle}>كيف تجمع النقاط؟</Text>
<Text style={s.infoText}>كل ريال مدفوع يمنحك نقطة واحدة.</Text>
</View>
<View style={s.rewardRule}>
<Text style={s.infoTitle}>مكافأتك</Text>
<Text style={s.infoText}>500 نقطة = خصم 25 ريال على طلب جديد.</Text>
</View>
<Text style={s.muted}>تضاف النقاط بعد اكتمال الطلب وتأكيد الدفع.</Text>
<TouchableOpacity style={s.mainButton} onPress={()=>setPage('menu')}><Text style={s.white}>ابدأ الطلب واستبدل 500 نقطة</Text></TouchableOpacity>
<Text style={s.rewardHint}>بعد إضافة منتجات بقيمة 25 ريال أو أكثر، فعّل الخصم من السلة.</Text>
</View>
}

{page==='favorites'&&
<>
<Text style={s.heading}>أصنافي المفضلة ♥</Text>
{products.filter(p=>favorites.includes(p.id)).length?products.filter(p=>favorites.includes(p.id)).map(productCard):<Text style={s.empty}>لم تضف أي صنف للمفضلة بعد.</Text>}
</>
}

{page==='offers'&&
<>
<Text style={s.heading}>العروض والمكافآت 🎁</Text>
<View style={s.offerCard}>
<Text style={s.offerBadge}>عرض برنامج الولاء</Text>
<Text style={s.offerTitle}>خصم 25 ريال</Text>
<Text style={s.offerDescription}>اجمع 500 نقطة واستبدلها بخصم 25 ريال على طلبك التالي.</Text>
<View style={s.offerPointsRow}>
<Text style={s.offerPoints}>{Number(profile?.points||0)} نقطة</Text>
<Text style={s.offerRemaining}>{Math.max(0,500-Number(profile?.points||0))} نقطة متبقية</Text>
</View>
<View style={s.offerTrack}><View style={[s.offerProgress,{width:Math.min(100,Number(profile?.points||0)/5)+'%'}]}/></View>
<TouchableOpacity style={s.mainButton} onPress={()=>setPage('rewards')}>
<Text style={s.white}>تفاصيل المكافآت</Text>
</TouchableOpacity>
</View>
<Text style={s.muted}>تُحتسب النقاط بعد اكتمال الطلب وتأكيد استلام المبلغ.</Text>
</>
}

{page==='orders'&&
<>
<Text style={s.heading}>طلباتي 📦</Text>
<TouchableOpacity onPress={loadOrders}>
<Text style={s.link}>تحديث الطلبات ↻</Text>
</TouchableOpacity>
{orders.length?orders.map(o=>orderCard(o)):
<Text style={s.empty}>لا توجد طلبات حتى الآن.</Text>}
</>
}

{page==='admin'&&admin&&
<>
<Text style={s.heading}>إدارة الطلبات</Text>
<TouchableOpacity onPress={loadAdminOrders}>
<Text style={s.link}>تحديث الطلبات ↻</Text>
</TouchableOpacity>
{adminOrders.length?adminOrders.map(o=>orderCard(o,true)):
<Text style={s.empty}>لا توجد طلبات حاليًا.</Text>}
</>
}

<TouchableOpacity style={s.logout} onPress={logout}>
<Text style={s.red}>تسجيل الخروج</Text>
</TouchableOpacity>

</ScrollView>
</SafeAreaView>
);
}

const s=StyleSheet.create({
safe:{flex:1,backgroundColor:'#f4eee5'},
center:{flex:1,justifyContent:'center',alignItems:'center'},
auth:{flexGrow:1,justifyContent:'center',padding:20},
content:{padding:16,paddingBottom:48},


header:{backgroundColor:'#2f1d16',paddingHorizontal:18,paddingVertical:16,flexDirection:'row',justifyContent:'space-between',alignItems:'center',borderBottomWidth:1,borderColor:'#62402d',elevation:5},
headerActions:{flexDirection:'row',alignItems:'center',gap:10},
bellButton:{width:42,height:42,borderRadius:14,backgroundColor:'#523629',alignItems:'center',justifyContent:'center'},
bellIcon:{fontSize:20},
bellBadge:{position:'absolute',top:-3,right:-3,minWidth:18,height:18,borderRadius:9,backgroundColor:'#d49a4b',alignItems:'center',justifyContent:'center',paddingHorizontal:3},
bellBadgeText:{color:'#2f1d16',fontSize:10,fontWeight:'bold'},
logo:{fontSize:24,color:'#f4d8ad',fontWeight:'bold'},
tagline:{fontSize:12,color:'#d5b18b',marginTop:3},
pointsBox:{backgroundColor:'#d7ad70',paddingHorizontal:14,paddingVertical:7,borderRadius:14,alignItems:'center'},
points:{fontSize:20,color:'#3b261d',fontWeight:'bold'},
pointsLabel:{fontSize:12,color:'#684b36'},

nav:{backgroundColor:'#3b261d',maxHeight:61,paddingVertical:3},
navItem:{paddingHorizontal:17,paddingVertical:12,marginHorizontal:4,marginVertical:5,borderRadius:18,backgroundColor:'#52382b',borderWidth:1,borderColor:'#694b38'},
navText:{color:'#f0dfca',fontWeight:'700',fontSize:13},
active:{backgroundColor:'#d5a35e'},
activeText:{color:'#2f1d16'},

heroCard:{backgroundColor:'#3b241a',borderRadius:25,marginBottom:20,overflow:'hidden',minHeight:255,justifyContent:'flex-end',elevation:4},
heroImage:{position:'absolute',width:'100%',height:'100%',opacity:0.58},
heroOverlay:{padding:23,backgroundColor:'rgba(40,23,15,0.28)',alignItems:'flex-start'},
heroSmall:{color:'#f3d6ae',fontSize:15},
heroTitle:{color:'#fff',fontSize:31,fontWeight:'bold',marginVertical:7},
heroText:{color:'#fff1df',fontSize:14,textAlign:'left'},
heroButton:{backgroundColor:'#d9ad6c',paddingVertical:12,paddingHorizontal:23,borderRadius:13,marginTop:17},
heroButtonText:{color:'#302018',fontWeight:'bold',fontSize:15},

infoCard:{backgroundColor:'#fff',padding:17,borderRadius:20,marginVertical:8,flexDirection:'row',alignItems:'center',borderWidth:1,borderColor:'#ead9c6',elevation:2},
infoIcon:{fontSize:27,marginRight:13},
infoTitle:{fontSize:16,fontWeight:'bold',color:'#85451f',marginBottom:4},
infoText:{fontSize:13,color:'#65584c',marginVertical:2},
socialButton:{
backgroundColor:'#30251f',padding:14,
borderRadius:11,alignItems:'center',marginTop:12
},
noteSection:{backgroundColor:'#fff',padding:12,borderRadius:12,borderWidth:1,borderColor:'#d8c5b2',marginTop:12,marginBottom:8},
noteTitle:{fontSize:16,fontWeight:'bold',color:'#85451f',textAlign:'right',marginBottom:5},
noteInput:{minHeight:100,marginTop:4,backgroundColor:'#faf8f5',borderWidth:1,borderColor:'#cdb9a5'},
customerNoteBox:{backgroundColor:'#f8f1e9',padding:11,borderRadius:9,marginTop:10},

heading:{fontSize:24,fontWeight:'900',color:'#4b2d1e',marginVertical:8},
sectionTitle:{fontSize:19,fontWeight:'900',color:'#56351f',marginTop:12,marginBottom:5},
homeSectionHead:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginTop:7,marginBottom:10},
homeSectionTitle:{fontSize:19,fontWeight:'900',color:'#4b2d1e',textAlign:'right'},
homeSectionSub:{fontSize:12,color:'#8a7767',marginTop:3,textAlign:'right'},
categoryGrid:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',marginBottom:18},
categoryTile:{width:'48.5%',minHeight:154,borderRadius:19,padding:9,marginBottom:10,justifyContent:'center',borderWidth:1,borderColor:'#ead8c4',overflow:'hidden'},
categoryImage:{width:'100%',height:91,borderRadius:13,marginBottom:7,backgroundColor:'#eadfd3'},
categoryTileTitle:{fontSize:16,fontWeight:'900',color:'#4b2d1e',textAlign:'right'},
categoryTileHint:{fontSize:11,color:'#87684d',marginTop:5,textAlign:'right'},
quickSteps:{flexDirection:'row',justifyContent:'space-between',marginBottom:18},
quickStep:{width:'31.5%',backgroundColor:'#fff',borderRadius:16,padding:10,alignItems:'center',borderWidth:1,borderColor:'#eadfd3'},
quickStepIcon:{fontSize:23,marginBottom:5},
quickStepTitle:{fontSize:12,fontWeight:'900',color:'#56351f'},
quickStepSub:{fontSize:10,color:'#8a7767',marginTop:3,textAlign:'center'},
menuIntro:{backgroundColor:'#f0e3d3',padding:15,borderRadius:18,marginBottom:12,borderWidth:1,borderColor:'#e2cbb2'},
menuEyebrow:{fontSize:12,fontWeight:'800',color:'#a36a35',textAlign:'right'},
menuSub:{fontSize:13,color:'#796452',textAlign:'right',marginBottom:4},
productsHeading:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
resultCount:{fontSize:12,color:'#8c7967',backgroundColor:'#ead9c6',paddingHorizontal:10,paddingVertical:5,borderRadius:12},
categories:{maxHeight:52,marginBottom:8},
chip:{backgroundColor:'#ead9c6',paddingHorizontal:15,paddingVertical:11,borderRadius:20,marginRight:7},
chipActive:{backgroundColor:'#85451f'},
chipText:{color:'#583c28',fontWeight:'600'},
productCard:{backgroundColor:'#fff',padding:13,marginVertical:9,borderRadius:22,borderWidth:1,borderColor:'#ead9c6',overflow:'hidden',shadowColor:'#382319',shadowOpacity:0.09,shadowRadius:10,elevation:3},
productImage:{width:'100%',height:178,borderRadius:17,marginBottom:13,backgroundColor:'#eadfd3'},
productTop:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
product:{fontSize:17,fontWeight:'bold',color:'#422b1c',marginBottom:7},
productIcon:{fontSize:22},
productActions:{flexDirection:'row',alignItems:'center'},
favoriteButton:{paddingHorizontal:8,paddingVertical:2},
favoriteIcon:{fontSize:25,color:'#b3261e'},
searchInput:{backgroundColor:'#fff',borderWidth:1,borderColor:'#e6d9cb',padding:13,borderRadius:11,marginBottom:10,textAlign:'right',color:'#38291e'},
muted:{color:'#766d65',fontSize:14,marginVertical:4},
priceRow:{
flexDirection:'row',justifyContent:'space-between',
alignItems:'center',marginTop:10,paddingTop:9,
borderTopWidth:1,borderColor:'#f0e8df'
},
variant:{fontSize:14,color:'#6b5542'},
price:{fontSize:16,fontWeight:'bold',color:'#85451f'},
addButton:{backgroundColor:'#85451f',paddingVertical:9,paddingHorizontal:16,borderRadius:9},

cartCard:{
backgroundColor:'#fff',padding:15,marginVertical:6,
borderRadius:13,borderWidth:1,borderColor:'#eee3d7'
},
quantityRow:{flexDirection:'row',alignItems:'center',marginTop:10},
quantityButton:{
backgroundColor:'#85451f',width:36,height:34,
borderRadius:8,alignItems:'center',justifyContent:'center'
},
quantity:{fontSize:17,fontWeight:'bold',marginHorizontal:18,color:'#422b1c'},
totalCard:{
backgroundColor:'#fff',padding:17,borderRadius:14,
marginVertical:12,borderWidth:1,borderColor:'#eadbca'
},
totalLine:{fontSize:15,color:'#625448',marginVertical:5},
totalDivider:{height:1,backgroundColor:'#eadbca',marginVertical:8},
totalFinal:{fontSize:21,fontWeight:'bold',color:'#85451f'},
rewardButton:{
backgroundColor:'#b47a36',padding:14,
borderRadius:10,alignItems:'center',marginVertical:6
},
rewardActive:{backgroundColor:'#777'},
pickupNote:{
textAlign:'center',color:'#85451f',
fontWeight:'bold',padding:10
},
mainButton:{
backgroundColor:'#85451f',padding:15,
borderRadius:11,alignItems:'center',marginVertical:8
},

rewardCard:{
backgroundColor:'#fff',padding:20,borderRadius:16,
alignItems:'center',marginTop:10
},
rewardEmoji:{fontSize:42,marginBottom:8},
bigPoints:{fontSize:38,fontWeight:'bold',color:'#85451f',marginTop:10},
rewardRule:{backgroundColor:'#f8f1e9',padding:14,borderRadius:13,width:'100%',marginTop:12},
rewardHint:{color:'#8a6547',fontSize:12,textAlign:'center',marginTop:7},
notificationHeadingRow:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
notificationCard:{backgroundColor:'#fff',padding:16,borderRadius:16,marginVertical:7,borderWidth:1,borderColor:'#eadfd3'},
notificationUnread:{borderColor:'#c48b43',backgroundColor:'#fffaf2'},
notificationTitle:{fontSize:16,fontWeight:'bold',color:'#523323',textAlign:'right'},
notificationBody:{fontSize:14,color:'#766d65',textAlign:'right',marginTop:6},
notificationDate:{fontSize:11,color:'#a08b78',textAlign:'right',marginTop:8},
emptyNotification:{backgroundColor:'#fff',padding:18,borderRadius:16,alignItems:'center',marginTop:10},

offerCard:{backgroundColor:'#fff',padding:18,borderRadius:16,borderWidth:1,borderColor:'#e8d5bf',marginTop:8},
offerBadge:{alignSelf:'flex-start',backgroundColor:'#f4e5d3',color:'#85451f',paddingHorizontal:11,paddingVertical:6,borderRadius:15,fontWeight:'bold',overflow:'hidden'},
offerTitle:{fontSize:27,fontWeight:'bold',color:'#85451f',marginTop:13},
offerDescription:{fontSize:14,color:'#65584c',lineHeight:23,marginTop:6},
offerPointsRow:{flexDirection:'row',justifyContent:'space-between',marginTop:18},
offerPoints:{fontSize:16,fontWeight:'bold',color:'#287a45'},
offerRemaining:{fontSize:13,color:'#766d65'},
offerTrack:{height:9,backgroundColor:'#eee3d7',borderRadius:8,overflow:'hidden',marginTop:9},
offerProgress:{height:9,backgroundColor:'#b47a36',borderRadius:8},
trackingBox:{backgroundColor:'#fbf7f1',padding:12,borderRadius:10,marginTop:12,borderWidth:1,borderColor:'#eadbca'},
trackingSteps:{flexDirection:'row',justifyContent:'space-between',marginTop:12},
trackingStep:{flex:1,alignItems:'center'},
trackingDot:{width:12,height:12,borderRadius:6,backgroundColor:'#d8cabc',marginBottom:5},
trackingDotActive:{backgroundColor:'#287a45'},
trackingText:{fontSize:11,color:'#8b8178',textAlign:'center'},
trackingTextActive:{color:'#287a45',fontWeight:'bold'},
cancelledText:{color:'#b3261e',fontWeight:'bold',marginTop:8},
reorderButton:{backgroundColor:'#a96a32',padding:12,borderRadius:9,alignItems:'center',marginTop:13},
orderCard:{
backgroundColor:'#fff',padding:16,marginVertical:9,
borderRadius:14,borderWidth:1,borderColor:'#eadfd3'
},
orderHead:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
orderNumber:{fontSize:17,fontWeight:'bold',color:'#85451f'},
orderIcon:{fontSize:22},
orderLine:{
flexDirection:'row',justifyContent:'space-between',
alignItems:'center',marginTop:9
},
status:{fontWeight:'bold',color:'#85451f'},
paid:{fontWeight:'bold',color:'#287a45'},
unpaid:{fontWeight:'bold',color:'#b36b23'},
discountText:{color:'#287a45',fontWeight:'bold',marginTop:9},
adminActions:{marginTop:12,borderTopWidth:1,borderColor:'#eee3d7',paddingTop:10},
sectionLabel:{fontWeight:'bold',color:'#68452c'},
wrap:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',marginTop:8},
statusButton:{
backgroundColor:'#85451f',paddingVertical:9,
paddingHorizontal:11,borderRadius:8,margin:3
},
statusSelected:{backgroundColor:'#777'},
confirmBox:{
backgroundColor:'#f8f1e9',borderWidth:1,
borderColor:'#e4d0b9',padding:12,borderRadius:11,marginTop:12
},
confirmTitle:{fontSize:15,fontWeight:'bold',color:'#85451f',marginBottom:8},
pay:{
backgroundColor:'#287a45',padding:13,
borderRadius:9,alignItems:'center',margin:4,flexGrow:1
},
cancel:{
backgroundColor:'#777',padding:13,
borderRadius:9,alignItems:'center',margin:4
},

authLogo:{alignItems:'center',marginBottom:25},
authCard:{
backgroundColor:'#fff',padding:20,borderRadius:17,
borderWidth:1,borderColor:'#eadfd3'
},
authTitle:{fontSize:22,fontWeight:'bold',color:'#85451f',marginBottom:5},
input:{
backgroundColor:'#faf8f5',borderWidth:1,
borderColor:'#e6d9cb',padding:14,borderRadius:10,
marginVertical:7,textAlign:'right',color:'#38291e'
},
link:{color:'#85451f',fontWeight:'bold',textAlign:'center',padding:13},
empty:{color:'#766d65',textAlign:'center',padding:25,backgroundColor:'#fff',borderRadius:12,marginVertical:10},
logout:{padding:15,alignItems:'center',marginTop:15},
red:{color:'#b3261e',fontWeight:'bold'},
white:{color:'#fff',fontWeight:'bold',textAlign:'center'}
});
