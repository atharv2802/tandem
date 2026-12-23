-- Fictional purchases relative to today in India
with d as (select (now() at time zone 'Asia/Kolkata')::date as today)
insert into tandem.entries(payer,amount,paid_at,merchant,original,category,account,kind,review,captured,reference)
select ('00000000-0000-4000-8000-00000000000' || p)::uuid, price*100, today-days+tm::time,
  shop,shop,cat,case when p=1 then 'Bank of India' when days%3=0 then 'Secondary' else 'Primary' end,
  'Expense', case when shop in ('Corner Store','City Services') then 'Check merchant and category' else '' end,
  true, lpad(row_number() over ()::text,12,'0')
from d, (values
(0,'09:40',1,125,'City Garage','Parking'),
(0,'08:25',2,320,'Blue Tokai','Food'),
(1,'20:58',2,1480,'Blinkit','Groceries'),
(1,'16:40',1,460,'Uber','Transport'),
(2,'18:22',1,685,'Corner Store','Shopping'),
(2,'15:46',2,949,'Swiggy','Food'),
(2,'15:49',2,949,'Swiggy','Food'),
(3,'12:45',1,3200,'Westside','Shopping'),
(4,'10:10',2,1280,'Zepto','Groceries'),
(5,'09:40',1,640,'Cafe Delhi Heights','Food'),
(6,'15:30',2,1600,'City Services','Utilities'),
(7,'12:42',2,2750,'DMart','Groceries'),
(9,'11:52',1,2240,'Indian Oil','Fuel'),
(10,'11:52',2,815,'Swiggy','Food'),
(11,'09:52',1,1799,'Jio Fiber','Utilities'),
(13,'12:30',2,2590,'Myntra','Shopping'),
(14,'09:33',1,330,'Namma Metro','Transport'),
(16,'11:20',2,1250,'Fresh Basket','Groceries'),
(17,'18:25',1,1470,'Social','Food'),
(19,'14:35',2,760,'PVR','Entertainment'),
(20,'13:44',2,1240,'BigBasket','Groceries'),
(21,'10:35',1,960,'IKEA','Shopping'),
(22,'11:33',1,2120,'Apollo','Healthcare'),
(24,'11:23',2,2190,'Westside','Shopping'),
(29,'10:05',1,1400,'Indian Oil','Fuel'),
(31,'19:30',2,2325,'BigBasket','Groceries'),
(35,'09:45',2,245,'Blue Tokai','Food'),
(36,'16:40',1,1250,'Westside','Shopping'),
(38,'08:20',2,2190,'Fresh Basket','Groceries'),
(39,'19:50',2,1300,'Book Nook','Shopping'),
(40,'18:05',1,2150,'Green Basket','Groceries'),
(42,'13:20',1,780,'Cafe Iris','Food'),
(43,'10:25',2,1670,'Bright Electric','Utilities'),
(44,'08:30',2,3150,'Oak Market','Groceries'),
(46,'16:55',1,1850,'Metro Fuel','Fuel'),
(47,'12:50',1,3100,'North Star','Shopping'),
(49,'17:35',2,1350,'Bluebell Clinic','Healthcare'),
(50,'14:25',1,860,'Little Spoon','Food'),
(51,'16:15',2,1600,'Fern Studio','Personal Care'),
(52,'10:30',1,1950,'Paper Kite','Shopping'),
(54,'17:10',2,2180,'City Supermarket','Groceries'),
(56,'12:35',1,1420,'Olive Kitchen','Food'),
(58,'09:15',2,970,'Daybreak','Food'),
(60,'15:15',1,2100,'Market Square','Groceries'),
-- Monthly bills: one paid, one still missing this month
(41,'09:50',1,1799,'Jio Fiber','Utilities'),
(72,'09:58',1,1799,'Jio Fiber','Utilities'),
(37,'11:05',2,1780,'City Power','Utilities'),
(67,'11:12',2,1860,'City Power','Utilities')
) as s(days,tm,p,price,shop,cat);

insert into tandem.captures(payer,ocr,photo,draft,reason)
values ('00000000-0000-4000-8000-000000000001','Sample receipt','',
  jsonb_build_object('merchant','Mango Tree Café','amounts',array[28000,4000],
    'category','Food','paid_at',to_char(now() at time zone 'Asia/Kolkata','YYYY-MM-DD"T"HH24:MI'),
    'reference','000000009876','account',''),
  'Found two amounts. Choose the amount paid.');

-- Savings towards two goals, plus what was there before Tandem
with g as (
  insert into tandem.goals(name,target) values ('Cabin weekend',3000000),('Rainy day fund',15000000) returning id,name
), d as (select (now() at time zone 'Asia/Kolkata')::date as today)
insert into tandem.savings(saver,amount,saved_on,kind,place,goal,notes)
select ('00000000-0000-4000-8000-00000000000' || p)::uuid, price*100, today-days, kind, place,
  (select id from g where name=goal), note
from d, (values
(0,1,5000,'Saved','SIP',null,'Index fund'),
(0,2,4000,'Saved','Bank','Cabin weekend',''),
(1,1,3500,'Saved','Bank','Cabin weekend',''),
(31,1,5000,'Saved','SIP',null,'Index fund'),
(33,2,6000,'Saved','Bank','Cabin weekend',''),
(36,2,10000,'Saved','Fixed deposit','Rainy day fund',''),
(62,1,5000,'Saved','SIP',null,'Index fund'),
(64,2,2000,'Taken out','Bank','Rainy day fund','New tyres'),
(70,1,40000,'Already saved','Fixed deposit','Rainy day fund',''),
(70,2,25000,'Already saved','Gold',null,'')
) as s(days,p,price,kind,place,goal,note);
