-- Fictional purchases relative to today in India
with d as (select (now() at time zone 'Asia/Kolkata')::date as today)
insert into tandem.entries(payer,amount,paid_at,merchant,original,category,account,kind,review,captured,reference)
select ('00000000-0000-4000-8000-00000000000' || p)::uuid, price*100, today-days+tm::time,
  shop,shop,cat,case when p=1 then 'Bank of India' when days%3=0 then 'Secondary' else 'Primary' end,
  'Expense', case when shop in ('Corner Store','City Services') then 'Check merchant and category' else '' end,
  true, lpad(row_number() over ()::text,12,'0')
from d, (values
(0,'09:14',1,80,'Parkplus','Parking'),
(0,'08:25',2,320,'Blue Tokai','Food'),
(1,'20:58',2,1480,'Blinkit','Groceries'),
(1,'16:40',1,460,'Uber','Transport'),
(2,'18:22',1,685,'Corner Store','Shopping'),
(2,'15:46',2,949,'Swiggy','Food'),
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
(35,'09:45',2,245,'Blue Tokai','Food')
) as s(days,tm,p,price,shop,cat);
